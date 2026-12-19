import type { APIRoute } from 'astro';
import { getSessionFromCookies, jsonResponse } from '../../../lib/auth';
import { listAuditRecords } from '../../../lib/audit';

export const GET: APIRoute = async ({ cookies }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  try {
    const records = await listAuditRecords();
    return jsonResponse({ ok: true, records });
  } catch (error) {
    console.error('[audit] API failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not load the audit log.' }, 500);
  }
};
