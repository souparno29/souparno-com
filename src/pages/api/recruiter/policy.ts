import type { APIRoute } from 'astro';
import { getSessionFromCookies, isSameOrigin, jsonResponse } from '../../../lib/auth';
import {
  getRecruiterPolicy,
  policyDefaults,
  saveRecruiterPolicy,
} from '../../../lib/recruiter-policy';

export const GET: APIRoute = async ({ cookies }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  try {
    const policy = await getRecruiterPolicy();
    return jsonResponse({ ok: true, policy, defaults: policyDefaults() });
  } catch (error) {
    console.error('[policy] read failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not load the fit-check rules.' }, 500);
  }
};

export const PUT: APIRoute = async ({ request, cookies }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: 'Request origin not allowed.' }, 403);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400);
  }

  try {
    const policy = await saveRecruiterPolicy(payload);
    return jsonResponse({ ok: true, policy });
  } catch (error) {
    console.error('[policy] save failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not save the fit-check rules right now.' }, 500);
  }
};

export const POST = PUT;
