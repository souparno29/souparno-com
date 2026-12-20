import { get, list, put } from '@vercel/blob';

/**
 * Private recruiter audit log, stored as one JSON blob per chat session.
 * Never exposed publicly; only readable through admin-authenticated APIs.
 * We store the recruiter's self-provided name/firm plus normalized job fields,
 * decision, matched/downloaded resume and booking status. No raw JD text.
 */

const PREFIX = 'recruiter-audit/leads/';

export type AuditDecision = '' | 'yes' | 'review' | 'no';
export type AuditBookingStatus = 'none' | 'booked' | 'failed';

export interface AuditRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  recruiterName: string;
  recruiterFirm: string;
  recruiterEmail: string;
  source: string;
  employer: string;
  roleTitle: string;
  roleType: string;
  workMode: string;
  payAmount: string;
  payUnit: string;
  techStack: string;
  domain: string;
  tools: string;
  certifications: string;
  location: string;
  relocation: string;
  decision: AuditDecision;
  interested: boolean;
  matchedResumeSlug: string;
  matchedResumeTitle: string;
  resumeDownloadedAt: string;
  downloadedResumeSlug: string;
  downloadedResumeTitle: string;
  bookingStatus: AuditBookingStatus;
  bookingStartTime: string;
  bookedAt: string;
  bookingAttemptAt: string;
}

const SAFE_ID = /^[A-Za-z0-9_-]{8,80}$/;

function storageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID));
}

function pathFor(id: string): string {
  return `${PREFIX}${id}.json`;
}

function clean(value: unknown, max: number): string {
  return String(value == null ? '' : value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function emptyRecord(id: string, now: string): AuditRecord {
  return {
    id,
    createdAt: now,
    updatedAt: now,
    recruiterName: '',
    recruiterFirm: '',
    recruiterEmail: '',
    source: '',
    employer: '',
    roleTitle: '',
    roleType: '',
    workMode: '',
    payAmount: '',
    payUnit: '',
    techStack: '',
    domain: '',
    tools: '',
    certifications: '',
    location: '',
    relocation: '',
    decision: '',
    interested: false,
    matchedResumeSlug: '',
    matchedResumeTitle: '',
    resumeDownloadedAt: '',
    downloadedResumeSlug: '',
    downloadedResumeTitle: '',
    bookingStatus: 'none',
    bookingStartTime: '',
    bookedAt: '',
    bookingAttemptAt: '',
  };
}

function parseRecord(raw: unknown): AuditRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const id = typeof data.id === 'string' && SAFE_ID.test(data.id) ? data.id : '';
  if (!id) return null;
  const now = new Date().toISOString();
  const base = emptyRecord(id, typeof data.createdAt === 'string' ? data.createdAt : now);
  const decision = data.decision === 'yes' || data.decision === 'review' || data.decision === 'no' ? data.decision : '';
  const bookingStatus = data.bookingStatus === 'booked' || data.bookingStatus === 'failed' ? data.bookingStatus : 'none';
  return {
    ...base,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : base.createdAt,
    recruiterName: clean(data.recruiterName, 100),
    recruiterFirm: clean(data.recruiterFirm, 120),
    recruiterEmail: clean(data.recruiterEmail, 200),
    source: clean(data.source, 60),
    employer: clean(data.employer, 160),
    roleTitle: clean(data.roleTitle, 140),
    roleType: clean(data.roleType, 30),
    workMode: clean(data.workMode, 30),
    payAmount: clean(data.payAmount, 30),
    payUnit: clean(data.payUnit, 20),
    techStack: clean(data.techStack, 600),
    domain: clean(data.domain, 300),
    tools: clean(data.tools, 400),
    certifications: clean(data.certifications, 400),
    location: clean(data.location, 140),
    relocation: clean(data.relocation, 20),
    decision,
    interested: Boolean(data.interested),
    matchedResumeSlug: clean(data.matchedResumeSlug, 80),
    matchedResumeTitle: clean(data.matchedResumeTitle, 160),
    resumeDownloadedAt: clean(data.resumeDownloadedAt, 40),
    downloadedResumeSlug: clean(data.downloadedResumeSlug, 80),
    downloadedResumeTitle: clean(data.downloadedResumeTitle, 160),
    bookingStatus,
    bookingStartTime: clean(data.bookingStartTime, 40),
    bookedAt: clean(data.bookedAt, 40),
    bookingAttemptAt: clean(data.bookingAttemptAt, 40),
  };
}

async function readRecord(id: string): Promise<AuditRecord | null> {
  if (!SAFE_ID.test(id) || !storageConfigured()) return null;
  try {
    const result = await get(pathFor(id), { access: 'private', useCache: false });
    if (!result || !result.stream) return null;
    return parseRecord(JSON.parse(await new Response(result.stream).text()));
  } catch {
    return null;
  }
}

async function writeRecord(record: AuditRecord): Promise<void> {
  if (!storageConfigured()) return;
  await put(pathFor(record.id), JSON.stringify(record, null, 2), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
}

export interface LeadAuditInput {
  id: string;
  lead: { name: string; firm: string };
  source: string;
  slots: {
    roleTitle: string;
    roleType: string;
    workMode: string;
    payAmount: string;
    payUnit: string;
    employer: string;
    techStack: string;
    domain: string;
    tools: string;
    certifications: string;
    location?: string;
    relocation?: string;
  };
  decision: AuditDecision;
  interested: boolean;
  matchedResumeSlug?: string;
  matchedResumeTitle?: string;
}

export async function recordLeadEvaluation(input: LeadAuditInput): Promise<void> {
  if (!SAFE_ID.test(input.id) || !storageConfigured()) return;
  try {
    const now = new Date().toISOString();
    const existing = await readRecord(input.id);
    const record = existing || emptyRecord(input.id, now);
    record.updatedAt = now;
    record.recruiterName = clean(input.lead?.name, 100);
    record.recruiterFirm = clean(input.lead?.firm, 120);
    record.source = clean(input.source, 60);
    record.employer = clean(input.slots.employer, 160);
    record.roleTitle = clean(input.slots.roleTitle, 140);
    record.roleType = input.slots.roleType;
    record.workMode = input.slots.workMode;
    record.payAmount = clean(input.slots.payAmount, 30);
    record.payUnit = input.slots.payUnit;
    record.techStack = clean(input.slots.techStack, 600);
    record.domain = clean(input.slots.domain, 300);
    record.tools = clean(input.slots.tools, 400);
    record.certifications = clean(input.slots.certifications, 400);
    record.decision = input.decision || '';
    record.interested = Boolean(input.interested);
    record.matchedResumeSlug = clean(input.matchedResumeSlug, 80);
    record.matchedResumeTitle = clean(input.matchedResumeTitle, 160);
    await writeRecord(record);
  } catch (error) {
    console.error('[audit] lead write failed:', error instanceof Error ? error.message : 'unknown');
  }
}

export async function recordResumeDownload(sessionId: string, slug: string, title: string): Promise<void> {
  if (!SAFE_ID.test(sessionId) || !storageConfigured()) return;
  try {
    const now = new Date().toISOString();
    const existing = await readRecord(sessionId);
    const record = existing || emptyRecord(sessionId, now);
    record.updatedAt = now;
    record.resumeDownloadedAt = now;
    record.downloadedResumeSlug = clean(slug, 80);
    record.downloadedResumeTitle = clean(title, 160);
    await writeRecord(record);
  } catch (error) {
    console.error('[audit] resume download write failed:', error instanceof Error ? error.message : 'unknown');
  }
}

export interface BookingAuditInput {
  sessionId: string;
  status: 'booked' | 'failed';
  startTime?: string;
  email?: string;
}

export async function recordBookingAttempt(input: BookingAuditInput): Promise<void> {
  if (!SAFE_ID.test(input.sessionId) || !storageConfigured()) return;
  try {
    const now = new Date().toISOString();
    const existing = await readRecord(input.sessionId);
    const record = existing || emptyRecord(input.sessionId, now);
    record.updatedAt = now;
    record.bookingAttemptAt = now;
    record.bookingStatus = input.status;
    if (input.email) record.recruiterEmail = clean(input.email, 200);
    if (input.status === 'booked') {
      record.bookingStartTime = clean(input.startTime || '', 40);
      record.bookedAt = now;
    }
    await writeRecord(record);
  } catch (error) {
    console.error('[audit] booking write failed:', error instanceof Error ? error.message : 'unknown');
  }
}

export async function listAuditRecords(): Promise<AuditRecord[]> {
  if (!storageConfigured()) return [];
  try {
    const { blobs } = await list({ prefix: PREFIX, limit: 1000 });
    const records = await Promise.all(
      blobs.map(async (blob) => {
        try {
          const result = await get(blob.pathname, { access: 'private', useCache: false });
          if (!result || !result.stream) return null;
          return parseRecord(JSON.parse(await new Response(result.stream).text()));
        } catch {
          return null;
        }
      })
    );
    return records
      .filter((record): record is AuditRecord => Boolean(record))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  } catch (error) {
    console.error('[audit] list failed:', error instanceof Error ? error.message : 'unknown');
    return [];
  }
}
