import type { APIRoute } from 'astro';
import {
  authConfigured,
  createOAuthState,
  getRedirectUri,
  setStateCookie,
} from '../../../lib/auth';

export const GET: APIRoute = async ({ request, cookies }) => {
  if (!authConfigured()) {
    return new Response(
      'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, AUTH_SECRET and ADMIN_GITHUB_LOGIN to the environment.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    );
  }

  const state = createOAuthState();
  setStateCookie(cookies, state, request);

  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID || '',
    redirect_uri: getRedirectUri(request),
    scope: 'read:user',
    state,
    allow_signup: 'false',
  });

  return new Response(null, {
    status: 302,
    headers: { Location: `https://github.com/login/oauth/authorize?${params.toString()}` },
  });
};
