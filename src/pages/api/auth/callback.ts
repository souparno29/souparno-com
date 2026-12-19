import type { APIRoute } from 'astro';
import {
  STATE_COOKIE,
  adminLogins,
  authConfigured,
  clearStateCookie,
  createSessionToken,
  getRedirectUri,
  getSiteUrl,
  setSessionCookie,
} from '../../../lib/auth';

function redirectTo(path: string, request: Request): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: new URL(path, getSiteUrl(request)).toString() },
  });
}

export const GET: APIRoute = async ({ request, cookies }) => {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');
  const cookieState = cookies.get(STATE_COOKIE)?.value;

  clearStateCookie(cookies, request);

  if (oauthError || !code || !state || !cookieState || state !== cookieState) {
    return redirectTo('/admin?error=oauth', request);
  }

  if (!authConfigured()) {
    return redirectTo('/admin?error=not_configured', request);
  }

  try {
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'souparno-com',
      },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: getRedirectUri(request),
      }),
    });

    const tokenData = (await tokenResponse.json()) as { access_token?: string; error?: string };
    if (!tokenResponse.ok || !tokenData.access_token) {
      return redirectTo('/admin?error=oauth', request);
    }

    const userResponse = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'souparno-com',
      },
    });
    if (!userResponse.ok) {
      return redirectTo('/admin?error=oauth', request);
    }

    const ghUser = (await userResponse.json()) as { id?: number; login?: string };
    const login = (ghUser.login || '').trim();
    const allowed = adminLogins();

    if (!login || !ghUser.id || !allowed.includes(login.toLowerCase())) {
      return redirectTo('/admin?error=unauthorized', request);
    }

    const token = createSessionToken(login, String(ghUser.id));
    setSessionCookie(cookies, token, request);
    return redirectTo('/admin', request);
  } catch (error) {
    console.error('[auth] callback failed:', error instanceof Error ? error.message : 'unknown');
    return redirectTo('/admin?error=oauth', request);
  }
};
