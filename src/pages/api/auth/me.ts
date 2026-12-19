import type { APIRoute } from 'astro';
import {
  authConfigured,
  getSessionFromCookies,
  jsonResponse,
} from '../../../lib/auth';

export const GET: APIRoute = async ({ cookies }) => {
  const session = getSessionFromCookies(cookies);
  return jsonResponse({
    configured: authConfigured(),
    authenticated: Boolean(session),
    login: session?.login || null,
  });
};
