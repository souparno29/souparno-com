import type { APIRoute } from 'astro';
import { getSessionFromCookies, isSameOrigin, jsonResponse } from '../../../lib/auth';
import { PostError, createPost, listPosts } from '../../../lib/posts';

export const GET: APIRoute = async ({ cookies }) => {
  try {
    const session = getSessionFromCookies(cookies);
    const posts = await listPosts(Boolean(session));
    return jsonResponse({ ok: true, posts });
  } catch (error) {
    if (error instanceof PostError) {
      return jsonResponse({ ok: false, error: error.message }, error.status);
    }
    console.error('[posts] list failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not load posts right now.' }, 500);
  }
};

export const POST: APIRoute = async ({ request, cookies }) => {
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
    const post = await createPost((payload || {}) as Record<string, unknown>);
    return jsonResponse({ ok: true, post }, 201);
  } catch (error) {
    if (error instanceof PostError) {
      return jsonResponse({ ok: false, error: error.message }, error.status);
    }
    console.error('[posts] create failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not save the post right now.' }, 500);
  }
};
