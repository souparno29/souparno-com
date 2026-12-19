import type { APIRoute } from 'astro';
import { getSessionFromCookies, isSameOrigin, jsonResponse } from '../../../lib/auth';
import { PostError, deletePost, getPost, updatePost } from '../../../lib/posts';

export const PUT: APIRoute = async ({ request, cookies, params }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: 'Request origin not allowed.' }, 403);

  const slug = params.slug || '';
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400);
  }

  try {
    const post = await updatePost(slug, (payload || {}) as Record<string, unknown>);
    return jsonResponse({ ok: true, post });
  } catch (error) {
    if (error instanceof PostError) {
      return jsonResponse({ ok: false, error: error.message }, error.status);
    }
    console.error('[posts] update failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not update the post right now.' }, 500);
  }
};

export const PATCH = PUT;

export const DELETE: APIRoute = async ({ request, cookies, params }) => {
  const session = getSessionFromCookies(cookies);
  if (!session) return jsonResponse({ ok: false, error: 'Please sign in first.' }, 401);
  if (!isSameOrigin(request)) return jsonResponse({ ok: false, error: 'Request origin not allowed.' }, 403);

  const slug = params.slug || '';
  try {
    await deletePost(slug);
    return jsonResponse({ ok: true });
  } catch (error) {
    if (error instanceof PostError) {
      return jsonResponse({ ok: false, error: error.message }, error.status);
    }
    console.error('[posts] delete failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not delete the post right now.' }, 500);
  }
};

export const GET: APIRoute = async ({ cookies, params }) => {
  const session = getSessionFromCookies(cookies);
  try {
    const post = await getPost(params.slug || '');
    if (!post || (!post.published && !session)) {
      return jsonResponse({ ok: false, error: 'Post not found.' }, 404);
    }
    return jsonResponse({ ok: true, post });
  } catch (error) {
    if (error instanceof PostError) {
      return jsonResponse({ ok: false, error: error.message }, error.status);
    }
    console.error('[posts] read failed:', error instanceof Error ? error.message : 'unknown');
    return jsonResponse({ ok: false, error: 'Could not load the post right now.' }, 500);
  }
};
