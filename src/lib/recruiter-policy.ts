import { get, put } from '@vercel/blob';
import {
  defaultPolicy,
  type RecruiterPolicy,
  type RoleType,
  type WorkMultipliers,
} from './recruiter';

const POLICY_PATH = 'recruiter-config/policy.json';

function storageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID));
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function parseMultipliers(value: unknown, fallback: WorkMultipliers): WorkMultipliers {
  const data = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    remote: clampNumber(data.remote, 0, 10, fallback.remote),
    hybrid: clampNumber(data.hybrid, 0, 10, fallback.hybrid),
    onsite: clampNumber(data.onsite, 0, 10, fallback.onsite),
  };
}

export function normalizePolicy(input: unknown, base: RecruiterPolicy = defaultPolicy()): RecruiterPolicy {
  const data = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const multipliersInput = data.multipliers && typeof data.multipliers === 'object' ? (data.multipliers as Record<string, unknown>) : {};
  const roles: RoleType[] = ['full-time', 'contract', 'temporary-ft'];
  const multipliers = {} as Record<RoleType, WorkMultipliers>;
  for (const role of roles) {
    multipliers[role] = parseMultipliers(multipliersInput[role], base.multipliers[role]);
  }
  return {
    baseAnnualPay: Math.round(clampNumber(data.baseAnnualPay, 0, 5_000_000, base.baseAnnualPay)),
    multipliers,
    temporaryFtAlwaysReview: typeof data.temporaryFtAlwaysReview === 'boolean' ? data.temporaryFtAlwaysReview : base.temporaryFtAlwaysReview,
    acceptAnyJob: typeof data.acceptAnyJob === 'boolean' ? data.acceptAnyJob : base.acceptAnyJob,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : base.updatedAt,
  };
}

export async function getRecruiterPolicy(): Promise<RecruiterPolicy> {
  const defaults = defaultPolicy();
  if (!storageConfigured()) return defaults;
  try {
    const result = await get(POLICY_PATH, { access: 'private', useCache: false });
    if (!result || !result.stream) return defaults;
    const parsed = JSON.parse(await new Response(result.stream).text());
    return normalizePolicy(parsed, defaults);
  } catch (error) {
    console.error('[recruiter-policy] read failed:', error instanceof Error ? error.message : 'unknown');
    return defaults;
  }
}

export async function saveRecruiterPolicy(input: unknown): Promise<RecruiterPolicy> {
  if (!storageConfigured()) throw new Error('Policy storage is not configured.');
  const current = await getRecruiterPolicy();
  const next = normalizePolicy(input, current);
  const saved: RecruiterPolicy = { ...next, updatedAt: new Date().toISOString() };
  await put(POLICY_PATH, JSON.stringify(saved, null, 2), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
  return saved;
}

export function policyDefaults(): RecruiterPolicy {
  return defaultPolicy();
}
