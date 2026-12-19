import { createHmac, timingSafeEqual } from 'node:crypto';
import { del, get, put } from '@vercel/blob';
import { isValidSlug, slugify } from './posts';
import type { MatchableResume } from './recruiter';

export interface ResumeRecord extends MatchableResume {
  slug: string;
  title: string;
  tags: string[];
  filename: string;
  pathname: string;
  size: number;
  uploadedAt: string;
  fallback?: boolean;
}

export const MAX_RESUME_BYTES = 4 * 1024 * 1024;
const INDEX_PATH = 'resume-library/index.json';
const PDF_PREFIX = 'resumes/';
const TOKEN_TTL_SECONDS = 60 * 60 * 24;

export const FALLBACK_RESUME: ResumeRecord = {
  slug: 'general',
  title: 'Delivery, Platform & Quality Engineering — General',
  tags: [
    'general', 'delivery', 'programme delivery', 'technical program manager', 'delivery lead',
    'qa architect', 'quality engineering', 'test architecture', 'devops manager', 'release engineering',
    'platform engineering', 'jenkins', 'terraform', 'github actions', 'python', 'postgresql', 'ai',
  ],
  filename: 'Souparno_Bandyopadhyay_Resume.pdf',
  pathname: 'resumes/general.pdf',
  size: 0,
  uploadedAt: '2026-12-19T00:00:00.000Z',
  fallback: true,
};

export class ResumeError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ResumeError';
    this.status = status;
  }
}

function storageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID));
}

function assertStorage(): void {
  if (!storageConfigured()) throw new ResumeError('Resume storage is not configured.', 503);
}

function secret(): string {
  const value = (process.env.AUTH_SECRET || '').trim();
  if (value.length < 16) throw new ResumeError('Download signing is not configured.', 503);
  return value;
}

function normalizeTags(input: unknown): string[] {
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
    const short = tag.slice(0, 48);
    if (seen.has(short)) continue;
    seen.add(short);
    tags.push(short);
    if (tags.length >= 30) break;
  }
  return tags;
}

function parseIndex(raw: unknown): ResumeRecord[] {
  if (!Array.isArray(raw)) return [];
  const records: ResumeRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const data = item as Record<string, unknown>;
    const slug = typeof data.slug === 'string' ? data.slug : '';
    const pathname = typeof data.pathname === 'string' ? data.pathname : '';
    if (!isValidSlug(slug) || !pathname.startsWith(PDF_PREFIX)) continue;
    records.push({
      slug,
      title: String(data.title || slug).slice(0, 140),
      tags: normalizeTags(data.tags),
      filename: String(data.filename || `${slug}.pdf`).slice(0, 160),
      pathname,
      size: Number(data.size) || 0,
      uploadedAt: typeof data.uploadedAt === 'string' ? data.uploadedAt : new Date().toISOString(),
    });
  }
  return records;
}

export async function readResumeIndex(): Promise<ResumeRecord[]> {
  if (!storageConfigured()) return [];
  try {
    const result = await get(INDEX_PATH, { access: 'private', useCache: false });
    if (!result || !result.stream) return [];
    const parsed = JSON.parse(await new Response(result.stream).text());
    return parseIndex(parsed);
  } catch (error) {
    console.error('[resumes] index read failed:', error instanceof Error ? error.message : 'unknown');
    return [];
  }
}

async function writeResumeIndex(records: ResumeRecord[]): Promise<void> {
  await put(INDEX_PATH, JSON.stringify(records, null, 2), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
}

export async function listStoredResumes(): Promise<ResumeRecord[]> {
  return readResumeIndex();
}

export async function listResumesForMatching(): Promise<ResumeRecord[]> {
  const stored = await readResumeIndex();
  const hasGeneral = stored.some((resume) => resume.slug === FALLBACK_RESUME.slug);
  return hasGeneral ? stored : [...stored, FALLBACK_RESUME];
}

export async function findResume(slug: string): Promise<ResumeRecord | null> {
  if (!isValidSlug(slug)) return null;
  const stored = await readResumeIndex();
  const found = stored.find((resume) => resume.slug === slug);
  if (found) return found;
  if (FALLBACK_RESUME.slug === slug) return FALLBACK_RESUME;
  return null;
}

export async function saveResume(input: {
  file: File;
  title: string;
  tags: unknown;
  slug?: string;
}): Promise<ResumeRecord> {
  assertStorage();
  const title = String(input.title || '').trim().slice(0, 140);
  if (!title) throw new ResumeError('Title is required.');
  const tags = normalizeTags(input.tags);
  if (!tags.length) throw new ResumeError('Add at least one tag so matching can find this resume.');

  const file = input.file;
  if (!file || typeof file.size !== 'number') throw new ResumeError('Choose a PDF file to upload.');
  if (file.size <= 0) throw new ResumeError('The PDF file is empty.');
  if (file.size > MAX_RESUME_BYTES) throw new ResumeError('PDF is too large (max 4 MB).');
  const filename = (file.name || '').slice(0, 160) || 'resume.pdf';
  if (!/\.pdf$/i.test(filename)) throw new ResumeError('Only PDF resumes can be uploaded.');
  const mediaType = String(file.type || '').toLowerCase();
  if (mediaType && mediaType !== 'application/pdf' && mediaType !== 'application/x-pdf' && mediaType !== 'application/octet-stream') {
    throw new ResumeError('Only PDF resumes can be uploaded.');
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length <= 0 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new ResumeError('That file is not a valid PDF.');
  }

  const slug = slugify(String(input.slug || '').trim() || title);
  if (!isValidSlug(slug)) throw new ResumeError('Slug must use lowercase letters, numbers and hyphens.');

  const existing = await readResumeIndex();
  if (existing.some((resume) => resume.slug === slug)) {
    throw new ResumeError('A resume with that slug already exists. Delete it first or choose another slug.', 409);
  }

  const pathname = `${PDF_PREFIX}${slug}.pdf`;
  await put(pathname, buffer, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: 'application/pdf',
    cacheControlMaxAge: 60,
  });

  const record: ResumeRecord = {
    slug,
    title,
    tags,
    filename,
    pathname,
    size: buffer.length,
    uploadedAt: new Date().toISOString(),
  };

  try {
    await writeResumeIndex([...existing, record]);
  } catch (error) {
    await del(pathname).catch(() => {});
    throw error;
  }
  return record;
}

export async function deleteResume(slug: string): Promise<void> {
  assertStorage();
  if (!isValidSlug(slug)) throw new ResumeError('Invalid slug.');
  const existing = await readResumeIndex();
  const record = existing.find((resume) => resume.slug === slug);
  if (!record) throw new ResumeError('Resume not found.', 404);
  await writeResumeIndex(existing.filter((resume) => resume.slug !== slug));
  await del(record.pathname).catch((error) => {
    console.error('[resumes] failed to delete PDF blob:', error instanceof Error ? error.message : 'unknown');
  });
}

export async function readResumeStream(record: ResumeRecord): Promise<ReadableStream<Uint8Array> | null> {
  assertStorage();
  const result = await get(record.pathname, { access: 'private', useCache: false });
  return result && result.stream ? result.stream : null;
}

export function signResumeToken(slug: string, sessionId?: string): string {
  const key = secret();
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
  const sid = sessionId && /^[A-Za-z0-9_-]{8,80}$/.test(sessionId) ? sessionId : undefined;
  const body = Buffer.from(JSON.stringify(sid ? { slug, exp, sid } : { slug, exp })).toString('base64url');
  const signature = createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyResumeToken(token: string | undefined): { slug: string; sid?: string } | null {
  if (!token || !token.includes('.')) return null;
  let key: string;
  try {
    key = secret();
  } catch {
    return null;
  }
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = createHmac('sha256', key).update(body).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { slug?: string; exp?: number; sid?: string };
    if (!payload.slug || !isValidSlug(payload.slug)) return null;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    const sid = typeof payload.sid === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(payload.sid) ? payload.sid : undefined;
    return sid ? { slug: payload.slug, sid } : { slug: payload.slug };
  } catch {
    return null;
  }
}

export function resumeDownloadUrl(record: ResumeRecord, sessionId?: string): string {
  const token = signResumeToken(record.slug, sessionId);
  return `/api/recruiter/resume?slug=${encodeURIComponent(record.slug)}&token=${encodeURIComponent(token)}`;
}
