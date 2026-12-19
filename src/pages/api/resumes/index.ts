import type { APIRoute } from 'astro';
import { getSessionFromCookies, isSameOrigin, jsonResponse } from '../../../lib/auth';
import { ResumeError, findResume, listStoredResumes, saveResume } from '../../../lib/resumes';

export const GET: APIRoute = async ({ cookies }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  try {
    const resumes = await listStoredResumes();
    return jsonResponse({ ok: true, resumes });
  } catch (error) {
    if (error instanceof ResumeError) return jsonResponse({ ok: false, error: error.message }, error.status);
    console.error('[resumes] list failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not load the resume library.' }, 500);
  }
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: 'Request origin not allowed.' }, 403);

  const length = Number(request.headers.get('content-length') || 0);
  if (length > 5 * 1024 * 1024) return jsonResponse({ ok: false, error: 'PDF is too large (max 4 MB).' }, 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid upload request.' }, 400);
  }

  const fileEntry = form.get('file');
  if (!(fileEntry instanceof File) || fileEntry.size <= 0) {
    return jsonResponse({ ok: false, error: 'Choose a PDF file to upload.' }, 400);
  }

  try {
    const resume = await saveResume({
      file: fileEntry,
      title: String(form.get('title') || ''),
      tags: String(form.get('tags') || ''),
      slug: String(form.get('slug') || ''),
    });
    return jsonResponse({ ok: true, resume }, 201);
  } catch (error) {
    if (error instanceof ResumeError) return jsonResponse({ ok: false, error: error.message }, error.status);
    console.error('[resumes] upload failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not upload that resume right now.' }, 500);
  }
};
