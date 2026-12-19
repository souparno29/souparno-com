import type { APIRoute } from 'astro';
import { jsonResponse } from '../../../lib/auth';
import { readResumeStream, verifyResumeToken, findResume } from '../../../lib/resumes';
import { recordResumeDownload } from '../../../lib/audit';

export const GET: APIRoute = async ({ request }) => {
  const url = new URL(request.url);
  const slug = url.searchParams.get('slug') || '';
  const token = url.searchParams.get('token') || '';
  const verified = verifyResumeToken(token);
  if (!verified || verified.slug !== slug) {
    return jsonResponse({ ok: false, error: 'This download link is invalid or has expired.' }, 403);
  }

  try {
    const resume = await findResume(slug);
    if (!resume) return jsonResponse({ ok: false, error: 'Resume not found.' }, 404);
    const stream = await readResumeStream(resume);
    if (!stream) return jsonResponse({ ok: false, error: 'Resume file not found.' }, 404);
    if (verified.sid) await recordResumeDownload(verified.sid, resume.slug, resume.title);
    const safeFilename = resume.filename.replace(/["\\\r\n]/g, '_');
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (error) {
    console.error('[recruiter] resume download failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not prepare that resume right now.' }, 500);
  }
};
