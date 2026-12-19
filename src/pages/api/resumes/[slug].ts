import type { APIRoute } from 'astro';
import { getSessionFromCookies, isSameOrigin, jsonResponse } from '../../../lib/auth';
import {
  ResumeError,
  deleteResume,
  findResume,
  readResumeStream,
} from '../../../lib/resumes';

export const GET: APIRoute = async ({ cookies, params }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  const slug = params.slug || '';
  try {
    const resume = await findResume(slug);
    if (!resume) return jsonResponse({ ok: false, error: 'Resume not found.' }, 404);
    const stream = await readResumeStream(resume);
    if (!stream) return jsonResponse({ ok: false, error: 'Resume file not found.' }, 404);
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${resume.filename.replace(/["\\\r\n]/g, '_')}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof ResumeError) return jsonResponse({ ok: false, error: error.message }, error.status);
    console.error('[resumes] download failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not load that resume right now.' }, 500);
  }
};

export const DELETE: APIRoute = async ({ request, cookies, params }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: 'Request origin not allowed.' }, 403);
  try {
    await deleteResume(params.slug || '');
    return jsonResponse({ ok: true });
  } catch (error) {
    if (error instanceof ResumeError) return jsonResponse({ ok: false, error: error.message }, error.status);
    console.error('[resumes] delete failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not delete that resume right now.' }, 500);
  }
};
