import type { APIRoute } from 'astro';

/**
 * POST /api/contact
 *
 * Accepts a validated contact-form submission and emails it to the site owner.
 * Recipient and mail credentials live in server-side environment variables and
 * are never exposed in the client bundle.
 *
 * Protection: same-origin check, honeypot, minimum fill time, per-IP rate
 * limiting, strict validation and length caps. No visitor IPs are stored.
 */

const rateBuckets = new Map<string, { start: number; count: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const MAX_BODY_BYTES = 16 * 1024;
const MIN_FILL_MS = 1200;

const INTERESTS = new Set([
  '',
  'Technical Program Manager / Delivery Lead',
  'QA Architect / Quality Engineering',
  'DevOps / Release / Platform Engineering',
  'Engineering Operations Manager',
  'Something else',
]);

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanLine(value: unknown, max: number): string {
  return String(value == null ? '' : value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanMessage(value: unknown, max: number): string {
  return String(value == null ? '' : value)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim()
    .slice(0, max);
}

function isValidEmail(value: string): boolean {
  if (!value || value.length > 200) return false;
  return /^[^\s@<>()[\]\\,;:]+@[^\s@<>()[\]\\,;:]+\.[A-Za-z]{2,}$/.test(value);
}

function parseAddress(input: string): { name: string; email: string } {
  const raw = cleanLine(input, 250);
  const match = raw.match(/^(.*)<([^<>]+)>$/);
  if (match) {
    return { name: match[1].trim().replace(/^"|"$/g, ''), email: match[2].trim() };
  }
  return { name: '', email: raw };
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.start > WINDOW_MS) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  if (rateBuckets.size > 5000) {
    for (const [key, value] of rateBuckets) {
      if (now - value.start > WINDOW_MS) rateBuckets.delete(key);
    }
  }
  return bucket.count <= MAX_PER_WINDOW;
}

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const hostHeader = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const host = hostHeader.split(',')[0].trim().toLowerCase();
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

interface ContactPayload {
  name: string;
  email: string;
  company: string;
  interest: string;
  message: string;
}

function buildMessage(payload: ContactPayload): { subject: string; text: string; html: string } {
  const lines = [
    'New message from souparno.com',
    '',
    `Name: ${payload.name}`,
    `Email: ${payload.email}`,
    `Company: ${payload.company || '—'}`,
    `Reason: ${payload.interest || '—'}`,
    '',
    'Message:',
    payload.message,
    '',
    '—',
    'Sent via the contact form at souparno.com',
  ];
  const text = lines.join('\n');
  const html = [
    '<div style="font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.6;color:#11161d">',
    '<p style="margin:0 0 16px;font-size:13px;color:#66707c">New message from <strong>souparno.com</strong></p>',
    '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:16px">',
    `<tr><td style="padding:4px 16px 4px 0;color:#66707c;font-size:13px">Name</td><td style="padding:4px 0"><strong>${escapeHtml(payload.name)}</strong></td></tr>`,
    `<tr><td style="padding:4px 16px 4px 0;color:#66707c;font-size:13px">Email</td><td style="padding:4px 0">${escapeHtml(payload.email)}</td></tr>`,
    `<tr><td style="padding:4px 16px 4px 0;color:#66707c;font-size:13px">Company</td><td style="padding:4px 0">${escapeHtml(payload.company || '—')}</td></tr>`,
    `<tr><td style="padding:4px 16px 4px 0;color:#66707c;font-size:13px">Reason</td><td style="padding:4px 0">${escapeHtml(payload.interest || '—')}</td></tr>`,
    '</table>',
    `<div style="padding:16px 18px;background:#f6f4ee;border-radius:12px;white-space:pre-wrap">${escapeHtml(payload.message)}</div>`,
    `<p style="margin:16px 0 0;font-size:12px;color:#66707c">Reply directly to this email to respond to ${escapeHtml(payload.name)}.</p>`,
    '</div>',
  ].join('');

  return {
    subject: `Website enquiry — ${payload.name}${payload.company ? ` (${payload.company})` : ''}`,
    text,
    html,
  };
}

async function sendWithResend(
  apiKey: string,
  toEmail: string,
  fromRaw: string,
  replyToEmail: string,
  message: { subject: string; text: string; html: string }
): Promise<void> {
  const from = parseAddress(fromRaw);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: from.name ? `${from.name} <${from.email}>` : from.email,
      to: [toEmail],
      reply_to: replyToEmail,
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
  });
  if (!response.ok) {
    let detail = '';
    try {
      const data = (await response.json()) as { message?: string };
      detail = data.message || '';
    } catch {}
    throw new Error(`resend_http_${response.status}${detail ? `: ${detail}` : ''}`);
  }
}

async function sendWithSendGrid(
  apiKey: string,
  toEmail: string,
  fromRaw: string,
  replyTo: { email: string; name: string },
  message: { subject: string; text: string; html: string }
): Promise<void> {
  const from = parseAddress(fromRaw);
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: toEmail }], subject: message.subject }],
      from: { email: from.email, name: from.name || 'Website' },
      reply_to: { email: replyTo.email, name: replyTo.name || undefined },
      content: [
        { type: 'text/plain', value: message.text },
        { type: 'text/html', value: message.html },
      ],
    }),
  });
  if (!response.ok && response.status !== 202) {
    let detail = '';
    try {
      const data = (await response.json()) as { errors?: Array<{ message?: string }>; message?: string };
      detail = data.errors?.[0]?.message || data.message || '';
    } catch {}
    throw new Error(`sendgrid_http_${response.status}${detail ? `: ${detail}` : ''}`);
  }
}

async function sendWithSmtp(
  toEmail: string,
  fromRaw: string,
  replyTo: { email: string; name: string },
  message: { subject: string; text: string; html: string }
): Promise<void> {
  const nodemailerModule = await import('nodemailer');
  const nodemailer = nodemailerModule.default || nodemailerModule;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const from = parseAddress(fromRaw || process.env.SMTP_USER || '');
  await transporter.sendMail({
    from: from.name ? `${from.name} <${from.email}>` : from.email,
    to: toEmail,
    replyTo: replyTo.name ? `${replyTo.name} <${replyTo.email}>` : replyTo.email,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!isAllowedOrigin(request)) {
    return json({ ok: false, error: 'Request origin not allowed.' }, 403);
  }

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: 'Invalid request.' }, 413);
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return json({ ok: false, error: 'Invalid request.' }, 400);
  }

  const name = cleanLine(body.name, 120);
  const email = cleanLine(body.email, 200);
  const company = cleanLine(body.company, 160);
  const interest = cleanLine(body.interest, 120);
  const message = cleanMessage(body.message, 5000);
  const honeypot = cleanLine(body.website, 200);
  const startedAt = Number(body.form_started_at);

  // Honeypot and fill-time traps: pretend success, send nothing.
  if (honeypot) return json({ ok: true });
  if (Number.isFinite(startedAt) && startedAt > 0 && Date.now() - startedAt < MIN_FILL_MS) {
    return json({ ok: true });
  }

  if (!name) return json({ ok: false, error: 'Please enter your name.' }, 400);
  if (!isValidEmail(email)) return json({ ok: false, error: 'Please enter a valid email address.' }, 400);
  if (message.length < 5) return json({ ok: false, error: 'Please write a short message.' }, 400);
  if (!INTERESTS.has(interest)) {
    return json({ ok: false, error: 'Please choose a valid reason for reaching out.' }, 400);
  }

  const forwarded = request.headers.get('x-forwarded-for');
  const ip = (forwarded && forwarded.split(',')[0].trim()) || clientAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return json({ ok: false, error: 'Too many messages sent. Please try again later.' }, 429);
  }

  const toEmail = (process.env.CONTACT_TO_EMAIL || '').trim();
  const fromRaw = (process.env.CONTACT_FROM_EMAIL || '').trim();
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const sendgridKey = (process.env.SENDGRID_API_KEY || '').trim();
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

  if (!toEmail || (!resendKey && !sendgridKey && !smtpConfigured)) {
    console.error('[contact] email provider not configured');
    return json({ ok: false, error: 'The contact form is temporarily unavailable. Please try again later.' }, 503);
  }

  if (!fromRaw && !smtpConfigured) {
    console.error('[contact] CONTACT_FROM_EMAIL is not configured');
    return json({ ok: false, error: 'The contact form is temporarily unavailable. Please try again later.' }, 503);
  }

  const payload: ContactPayload = { name, email, company, interest, message };
  const built = buildMessage(payload);
  const replyTo = { email, name };

  try {
    if (resendKey) {
      const from = fromRaw || 'Souparno Website <onboarding@resend.dev>';
      await sendWithResend(resendKey, toEmail, from, email, built);
    } else if (sendgridKey) {
      await sendWithSendGrid(sendgridKey, toEmail, fromRaw, replyTo, built);
    } else {
      await sendWithSmtp(toEmail, fromRaw, replyTo, built);
    }
    console.log('[contact] message sent');
    return json({ ok: true });
  } catch (error) {
    console.error('[contact] send failed:', error instanceof Error ? error.message : 'unknown');
    return json({ ok: false, error: 'The message could not be sent right now. Please try again shortly.' }, 502);
  }
};

export const GET: APIRoute = () =>
  new Response(JSON.stringify({ ok: false, error: 'Method not allowed.' }), {
    status: 405,
    headers: { 'Content-Type': 'application/json; charset=utf-8', Allow: 'POST' },
  });
