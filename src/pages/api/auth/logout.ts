import type { APIRoute } from 'astro';
import { clearSessionCookie, isSameOrigin, jsonResponse } from '../../../lib/auth';

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isSameOrigin(request)) {
    return jsonResponse({ ok: false, error: 'Request origin not allowed.' }, 403);
  }
  clearSessionCookie(cookies, request);
  return jsonResponse({ ok: true });
};
