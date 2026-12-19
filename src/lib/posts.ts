import { del, get, list, put } from '@vercel/blob';
import { excerptFrom } from './markdown';

export type PostType = 'post' | 'link';

export interface Post {
  slug: string;
  title: string;
  type: PostType;
  url: string;
  excerpt: string;
  content: string;
  tags: string[];
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PostInput {
  slug?: string;
  title?: string;
  type?: string;
  url?: string;
  excerpt?: string;
  content?: string;
  tags?: string[] | string;
  published?: boolean;
}

export class PostError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'PostError';
    this.status = status;
  }
}

const POST_PREFIX = 'posts/';
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 80;
const MAX_TITLE = 160;
const MAX_EXCERPT = 320;
const MAX_CONTENT = 20_000;
const MAX_URL = 2_000;
const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 32;

function storageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID));
}

function assertStorage(): void {
  if (!storageConfigured()) {
    throw new PostError('Blog storage is not configured.', 503);
  }
}

function pathFor(slug: string): string {
  return `${POST_PREFIX}${slug}.json`;
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, MAX_SLUG)
    .replace(/-+$/g, '') || 'post';
}

export function isValidSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= MAX_SLUG && SLUG_PATTERN.test(slug);
}

export function normalizeTags(input: PostInput['tags']): string[] {
  const list = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(',')
      : [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of list) {
    const tag = String(raw).trim().replace(/^#/, '').toLowerCase();
    if (!tag) continue;
    const short = tag.slice(0, MAX_TAG_LENGTH);
    if (seen.has(short)) continue;
    seen.add(short);
    tags.push(short);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

function cleanString(value: unknown, max: number): string {
  return String(value == null ? '' : value)
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isPostType(value: unknown): value is PostType {
  return value === 'post' || value === 'link';
}

function asDate(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const time = new Date(value).getTime();
    if (!Number.isNaN(time)) return new Date(time).toISOString();
  }
  return fallback;
}

function parsePost(raw: unknown): Post | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const slug = typeof data.slug === 'string' ? data.slug : '';
  const title = typeof data.title === 'string' ? data.title : '';
  if (!isValidSlug(slug) || !title) return null;
  const now = new Date().toISOString();
  return {
    slug,
    title: title.slice(0, MAX_TITLE),
    type: isPostType(data.type) ? data.type : 'post',
    url: typeof data.url === 'string' ? data.url : '',
    excerpt: typeof data.excerpt === 'string' ? data.excerpt : '',
    content: typeof data.content === 'string' ? data.content : '',
    tags: normalizeTags(Array.isArray(data.tags) ? (data.tags as string[]) : []),
    published: Boolean(data.published),
    createdAt: asDate(data.createdAt, now),
    updatedAt: asDate(data.updatedAt, now),
  };
}

function normalizeInput(input: PostInput): Omit<Post, 'slug' | 'createdAt' | 'updatedAt'> {
  const title = cleanString(input.title, MAX_TITLE);
  if (!title) throw new PostError('Title is required.');

  const type = isPostType(input.type) ? input.type : 'post';
  const url = cleanString(input.url, MAX_URL);
  if (type === 'link') {
    if (!url) throw new PostError('A link post needs a URL.');
    if (!isValidHttpUrl(url)) throw new PostError('The URL must start with http:// or https://.');
  }

  const content = cleanString(input.content, MAX_CONTENT);
  if (type === 'post' && !content) throw new PostError('Post content is required.');

  const excerptInput = cleanString(input.excerpt, MAX_EXCERPT);
  const excerpt = excerptInput || excerptFrom(content || title, 220);
  const tags = normalizeTags(input.tags);

  return {
    title,
    type,
    url: type === 'link' ? url : '',
    excerpt,
    content,
    tags,
    published: Boolean(input.published),
  };
}

async function readBlobText(pathname: string): Promise<string | null> {
  const result = await get(pathname, { access: 'private', useCache: false });
  if (!result) return null;
  if (!result.stream) return null;
  return new Response(result.stream).text();
}

async function readPostByPath(pathname: string): Promise<Post | null> {
  try {
    const text = await readBlobText(pathname);
    if (!text) return null;
    return parsePost(JSON.parse(text));
  } catch {
    return null;
  }
}

export async function getPost(slug: string): Promise<Post | null> {
  if (!isValidSlug(slug)) return null;
  assertStorage();
  return readPostByPath(pathFor(slug));
}

export async function getPublicPost(slug: string): Promise<Post | null> {
  const post = await getPost(slug);
  return post && post.published ? post : null;
}

export async function listPosts(includeDrafts = false): Promise<Post[]> {
  assertStorage();
  const { blobs } = await list({ prefix: POST_PREFIX, limit: 1000 });
  const posts = await Promise.all(blobs.map((blob) => readPostByPath(blob.pathname)));
  return posts
    .filter((post): post is Post => Boolean(post))
    .filter((post) => includeDrafts || post.published)
    .sort((a, b) => {
      const aTime = new Date(a.createdAt).getTime();
      const bTime = new Date(b.createdAt).getTime();
      if (aTime !== bTime) return bTime - aTime;
      return a.title.localeCompare(b.title);
    });
}

export async function createPost(input: PostInput): Promise<Post> {
  assertStorage();
  const title = cleanString(input.title, MAX_TITLE);
  if (!title) throw new PostError('Title is required.');

  let slug = cleanString(input.slug, MAX_SLUG).toLowerCase();
  if (slug) {
    slug = slugify(slug);
  } else {
    slug = slugify(title);
  }
  if (!isValidSlug(slug)) throw new PostError('Slug must use lowercase letters, numbers and hyphens.');

  const existing = await readPostByPath(pathFor(slug));
  if (existing) throw new PostError('A post with that slug already exists.', 409);

  const normalized = normalizeInput({ ...input, title });
  const now = new Date().toISOString();
  const post: Post = {
    ...normalized,
    slug,
    createdAt: now,
    updatedAt: now,
  };

  await put(pathFor(slug), JSON.stringify(post, null, 2), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });

  return post;
}

export async function updatePost(slug: string, input: PostInput): Promise<Post> {
  assertStorage();
  if (!isValidSlug(slug)) throw new PostError('Invalid slug.');
  const existing = await readPostByPath(pathFor(slug));
  if (!existing) throw new PostError('Post not found.', 404);

  const normalized = normalizeInput({
    ...input,
    title: input.title ?? existing.title,
    type: input.type ?? existing.type,
    url: input.url ?? existing.url,
    excerpt: input.excerpt ?? existing.excerpt,
    content: input.content ?? existing.content,
    tags: input.tags ?? existing.tags,
    published: input.published ?? existing.published,
  });

  const updated: Post = {
    ...existing,
    ...normalized,
    slug,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };

  await put(pathFor(slug), JSON.stringify(updated, null, 2), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });

  return updated;
}

export async function deletePost(slug: string): Promise<void> {
  assertStorage();
  if (!isValidSlug(slug)) throw new PostError('Invalid slug.');
  await del(pathFor(slug));
}
