import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';

export const SESSION_COOKIE = 'sb_session';
export const STATE_COOKIE = 'sb_oauth_state';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface Session {
  sub: string;
  login: string;
  exp: number;
}

function secret(): string | null {
  const value = (process.env.AUTH_SECRET || '').trim();
  return value.length >= 16 ? value : null;
}

export function authConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_CLIENT_ID &&
      process.env.GITHUB_CLIENT_SECRET &&
      secret() &&
      process.env.ADMIN_GITHUB_LOGIN
  );
}

export function adminLogins(): string[] {
  return (process.env.ADMIN_GITHUB_LOGIN || '')
    .split(',')
    .map((login) => login.trim().toLowerCase())
    .filter(Boolean);
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string, key: string): string {
  return createHmac('sha256', key).update(data).digest('base64url');
}

export function createSessionToken(login: string, sub: string): string {
  const key = secret();
  if (!key) throw new Error('AUTH_SECRET is not configured');
  const payload: Session = {
    sub: String(sub),
    login: String(login),
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const body = base64url(JSON.stringify(payload));
  return `${body}.${sign(body, key)}`;
}

export function verifySessionToken(token: string | undefined): Session | null {
  const key = secret();
  if (!key || !token || !token.includes('.')) return null;
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;

  const expected = sign(body, key);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Session;
    if (!payload || typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (!payload.login) return null;
    return payload;
  } catch {
    return null;
  }
}

function isSecure(request?: Request): boolean {
  if (request) {
    const siteUrl = (process.env.SITE_URL || '').trim();
    if (siteUrl) return siteUrl.startsWith('https://');
    return new URL(request.url).protocol === 'https:';
  }
  return (process.env.SITE_URL || 'https://souparno.com').startsWith('https://');
}

export function getSessionFromCookies(cookies: AstroCookies): Session | null {
  return verifySessionToken(cookies.get(SESSION_COOKIE)?.value);
}

export function setSessionCookie(cookies: AstroCookies, token: string, request?: Request): void {
  cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecure(request),
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(cookies: AstroCookies, request?: Request): void {
  cookies.delete(SESSION_COOKIE, {
    path: '/',
    secure: isSecure(request),
    sameSite: 'lax',
    httpOnly: true,
  });
}

export function createOAuthState(): string {
  return randomBytes(24).toString('hex');
}

export function setStateCookie(cookies: AstroCookies, state: string, request?: Request): void {
  cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: isSecure(request),
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: 600,
  });
}

export function clearStateCookie(cookies: AstroCookies, request?: Request): void {
  cookies.delete(STATE_COOKIE, {
    path: '/api/auth',
    secure: isSecure(request),
    sameSite: 'lax',
    httpOnly: true,
  });
}

export function getSiteUrl(request: Request): string {
  const configured = (process.env.SITE_URL || '').trim();
  const raw = configured || new URL(request.url).origin;
  return raw.replace(/\/+$/, '');
}

export function getRedirectUri(request: Request): string {
  return `${getSiteUrl(request)}/api/auth/callback`;
}

export function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!host) return false;

  let originHost: string;
  try {
    originHost = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  const hostname = host.split(':')[0];
  if (originHost === hostname) return true;
  if (hostname.startsWith('www.') && originHost === hostname.slice(4)) return true;
  if (originHost === `www.${hostname}`) return true;
  if (originHost.endsWith('.vercel.app')) return true;
  if (originHost === 'localhost' || originHost === '127.0.0.1') return true;
  return false;
}
