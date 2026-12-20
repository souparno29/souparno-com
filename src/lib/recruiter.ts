import { ADJACENCY_GROUPS } from './adjacency';

export type RoleType = 'full-time' | 'contract' | 'temporary-ft';
export type WorkMode = 'remote' | 'hybrid' | 'onsite';
export type PayUnit = 'yearly' | 'hourly';
export type RelocationAnswer = '' | 'yes' | 'no';
export type LocationClass = 'local' | 'non-local' | 'unknown';

export interface RecruiterProfile {
  roleTitle: string;
  roleType: RoleType;
  workMode: WorkMode;
  payAmount: number;
  payUnit: PayUnit;
  employer: string;
  techStack: string;
  domain: string;
  tools: string;
  certifications: string;
  location?: string;
  relocation?: RelocationAnswer;
}

export interface MatchableResume {
  slug: string;
  title: string;
  tags: string[];
  uploadedAt?: string;
}

export interface FitEvaluation {
  decision: 'yes' | 'review' | 'no';
  interested: boolean;
  headline: string;
  summary: string;
  reasons: string[];
  priority: number;
  compensation: {
    currency: 'CAD';
    payAmount: number;
    payUnit: PayUnit;
    offeredAnnual: number;
    offeredHourly: number;
    baseAnnual: number;
    multiplier: number;
    thresholdAnnual: number;
    thresholdHourly: number;
    clearsThreshold: boolean;
    gapAnnual: number;
  };
}

export const ROLE_TYPE_LABELS: Record<RoleType, string> = {
  'full-time': 'Full-time',
  contract: 'Contract',
  'temporary-ft': 'Temporary-FT',
};

export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
};

// Full-time remote clears at +10% over current base; hybrid/on-site need a bigger bump.
// Contract carries a premium because it typically carries no benefits or paid leave.
// Temporary-FT is always reviewed (lowest preference) regardless of pay.
export const MULTIPLIERS: Record<RoleType, Record<WorkMode, number>> = {
  'full-time': { remote: 1.1, hybrid: 1.2, onsite: 1.25 },
  contract: { remote: 1.2, hybrid: 1.35, onsite: 1.45 },
  'temporary-ft': { remote: 1.1, hybrid: 1.2, onsite: 1.25 },
};

export const HOURS_PER_YEAR = 2080;
export const DEFAULT_BASE_ANNUAL_PAY = 150000;
// Hybrid/on-site roles outside Vancouver / Metro Vancouver require relocation support
// AND at least a 30% salary bump over current base (or the role type's normal multiplier, whichever is higher).
export const RELOCATION_BUMP = 1.3;

/**
 * Classify a role location relative to Vancouver / Metro Vancouver.
 * Unknown/province-only answers stay unknown so the chat asks for a city;
 * anywhere clearly elsewhere is non-local and triggers the relocation question.
 */
export function classifyLocation(value: string): LocationClass {
  const raw = String(value || '').trim();
  if (!raw) return 'unknown';
  const text = raw.toLowerCase().replace(/\s+/g, ' ');
  if (/\bvancouver\s*,?\s*(?:island|wa\b|washington|usa|united states)/i.test(text)) return 'non-local';
  if (/\b(?:vancouver|metro vancouver|greater vancouver|lower mainland|burnaby|richmond|surrey|coquitlam|port coquitlam|port moody|new westminster|north vancouver|west vancouver|delta|langley|maple ridge|pitt meadows|white rock|bowen island)\b/i.test(text)) {
    return 'local';
  }
  if (/^(bc|b\.c\.|british columbia|canada|remote|hybrid|on[- ]?site|onsite|north america|anywhere|various|multiple|unknown|n\/a|not specified)$/i.test(text.replace(/[.]/g, '').trim())) {
    return 'unknown';
  }
  return 'non-local';
}

export interface WorkMultipliers {
  remote: number;
  hybrid: number;
  onsite: number;
}

export interface RecruiterPolicy {
  baseAnnualPay: number;
  multipliers: Record<RoleType, WorkMultipliers>;
  temporaryFtAlwaysReview: boolean;
  acceptAnyJob: boolean;
  updatedAt?: string;
}

export function defaultPolicy(): RecruiterPolicy {
  return {
    baseAnnualPay: getBaseAnnualPay(),
    multipliers: {
      'full-time': { remote: 1.1, hybrid: 1.2, onsite: 1.25 },
      contract: { remote: 1.2, hybrid: 1.35, onsite: 1.45 },
      'temporary-ft': { remote: 1.1, hybrid: 1.2, onsite: 1.25 },
    },
    temporaryFtAlwaysReview: true,
    acceptAnyJob: false,
  };
}

export function getBaseAnnualPay(): number {
  const raw = Number(process.env.RECRUITER_BASE_ANNUAL_PAY || '');
  return Number.isFinite(raw) && raw >= 30000 && raw <= 2000000 ? raw : DEFAULT_BASE_ANNUAL_PAY;
}

export function formatCad(value: number, decimals = 0): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    maximumFractionDigits: decimals,
  }).format(value);
}

export function evaluateFit(profile: RecruiterProfile, policy: RecruiterPolicy = defaultPolicy()): FitEvaluation {
  const baseAnnual = Number.isFinite(policy.baseAnnualPay) && policy.baseAnnualPay >= 0 ? policy.baseAnnualPay : getBaseAnnualPay();
  const standardMultiplier = policy.multipliers?.[profile.roleType]?.[profile.workMode] ?? MULTIPLIERS[profile.roleType][profile.workMode];
  const hybridOrOnsite = profile.workMode === 'hybrid' || profile.workMode === 'onsite';
  const requiresRelocation = hybridOrOnsite && classifyLocation(profile.location || '') === 'non-local';
  const multiplier = requiresRelocation ? Math.max(standardMultiplier, RELOCATION_BUMP) : standardMultiplier;
  const offeredAnnual = profile.payUnit === 'hourly' ? profile.payAmount * HOURS_PER_YEAR : profile.payAmount;
  const offeredHourly = offeredAnnual / HOURS_PER_YEAR;
  const thresholdAnnual = Math.round(baseAnnual * multiplier);
  const thresholdHourly = thresholdAnnual / HOURS_PER_YEAR;
  const clearsThreshold = offeredAnnual >= thresholdAnnual;
  const gapAnnual = offeredAnnual - thresholdAnnual;

  const roleLabel = ROLE_TYPE_LABELS[profile.roleType];
  const modeLabel = WORK_MODE_LABELS[profile.workMode];
  const compLine = `${roleLabel} ${modeLabel.toLowerCase()} requires at least ${formatCad(thresholdAnnual)}/yr equivalent (${formatCad(thresholdHourly, 2)}/hr). Your offer annualises to ${formatCad(offeredAnnual)} (${formatCad(offeredHourly, 2)}/hr) — ${clearsThreshold ? `${formatCad(Math.abs(gapAnnual))} above` : `${formatCad(Math.abs(gapAnnual))} short`}.`;

  const relocationLine = requiresRelocation
    ? profile.relocation === 'yes'
      ? `Role is outside Vancouver / Metro Vancouver; relocation support is provided, so it requires at least a ${Math.round((RELOCATION_BUMP - 1) * 100)}% bump over base (${formatCad(Math.round(baseAnnual * RELOCATION_BUMP))}/yr equivalent).`
      : 'Role is outside Vancouver / Metro Vancouver and relocation support was not confirmed as provided — not a fit.'
    : '';

  const compensation = {
    currency: 'CAD' as const,
    payAmount: profile.payAmount,
    payUnit: profile.payUnit,
    offeredAnnual: Math.round(offeredAnnual),
    offeredHourly,
    baseAnnual,
    multiplier,
    thresholdAnnual,
    thresholdHourly,
    clearsThreshold,
    gapAnnual: Math.round(gapAnnual),
  };

  // Relocation availability is a hard requirement: no relocation support means no move.
  if (requiresRelocation && profile.relocation !== 'yes') {
    return {
      decision: 'no',
      interested: false,
      headline: 'Not the right fit right now',
      summary: 'This role is outside Vancouver / Metro Vancouver and relocation support is not confirmed, so it is not a fit.',
      priority: profile.roleType === 'full-time' ? 1 : profile.roleType === 'contract' ? 2 : 3,
      reasons: [relocationLine, compLine],
      compensation,
    };
  }

  if (policy.acceptAnyJob) {
    return {
      decision: 'yes',
      interested: true,
      headline: 'Interested — let’s talk',
      summary: 'The accept-any-job override is on, so the role is a yes regardless of the usual pay threshold.',
      priority: profile.roleType === 'full-time' ? 1 : profile.roleType === 'contract' ? 2 : 3,
      reasons: [
        'Accept-any-job mode is enabled in the fit-check rules.',
        compLine,
      ],
      compensation,
    };
  }

  if (profile.roleType === 'temporary-ft' && policy.temporaryFtAlwaysReview) {
    // A relocation role still has to clear the 30% relocation bump before it gets the usual Temporary-FT review.
    if (requiresRelocation && !clearsThreshold) {
      return {
        decision: 'no',
        interested: false,
        headline: 'Not the right fit right now',
        summary: 'This relocation role does not clear the required salary bump, so it is not a fit right now.',
        priority: 3,
        reasons: [relocationLine, compLine],
        compensation,
      };
    }
    return {
      decision: 'review',
      interested: true,
      headline: 'I’ll take a look',
      summary: 'Temporary full-time is my lowest preference, but I will look at it anyway.',
      priority: 3,
      reasons: [
        'Temporary-FT roles are always reviewed rather than auto-rejected.',
        ...(relocationLine ? [relocationLine] : []),
        compLine,
      ],
      compensation,
    };
  }

  if (clearsThreshold) {
    return {
      decision: 'yes',
      interested: true,
      headline: 'Interested — let’s talk',
      summary: `This ${roleLabel.toLowerCase()} role at ${formatCad(offeredAnnual)} clears the bar for ${modeLabel.toLowerCase()} work.`,
      priority: profile.roleType === 'full-time' ? 1 : 2,
      reasons: [
        `${roleLabel} ${modeLabel.toLowerCase()} roles clear at ${formatCad(thresholdAnnual)}/yr equivalent; your offer is above it.`,
        ...(relocationLine ? [relocationLine] : []),
        compLine,
      ],
      compensation,
    };
  }

  return {
    decision: 'no',
    interested: false,
    headline: 'Not the right fit right now',
    summary: `The rate is below what a ${roleLabel.toLowerCase()}, ${modeLabel.toLowerCase()} role needs to make sense.`,
    priority: profile.roleType === 'full-time' ? 1 : 2,
    reasons: [...(relocationLine ? [relocationLine] : []), compLine],
    compensation,
  };
}

/* ---------- Resume matching: tags + title ---------- */

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'it', 'of', 'on', 'or',
  'the', 'to', 'with', 'role', 'roles', 'resume', 'cv', 'engineer', 'engineering', 'manager', 'senior',
  'staff', 'lead', 'principal', 'technical', 'specialist', 'architect', 'developer', 'degree', 'years',
]);

function canonical(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value: string): string[] {
  return canonical(value)
    .split(' ')
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function phrasePresent(haystack: string, phrase: string): boolean {
  const needle = canonical(phrase);
  if (!needle) return false;
  return (` ${haystack} `).includes(` ${needle} `);
}

/**
 * Expand a canonical query with adjacent terms from the verified skill/title map.
 * A role asking for AWS should score resumes that evidence GCP/GKE (and vice versa);
 * a "Test Lead" title should score QA/test-architecture resumes, etc.
 */
function expandWithAdjacency(text: string): string {
  const additions: string[] = [];
  for (const group of ADJACENCY_GROUPS) {
    if (group.terms.some((term) => phrasePresent(text, term))) {
      additions.push(...group.terms);
    }
  }
  return additions.length ? `${text} ${canonical(additions.join(' '))}` : text;
}

function matchQuery(profile: RecruiterProfile): { text: string; roleTokens: Set<string> } {
  const roleTitle = profile.roleTitle || '';
  const base = canonical(
    [
      roleTitle,
      profile.techStack,
      profile.domain,
      profile.tools,
      profile.certifications,
      ROLE_TYPE_LABELS[profile.roleType],
      WORK_MODE_LABELS[profile.workMode],
    ].join(' ')
  );
  const text = expandWithAdjacency(base);
  const expandedRole = expandWithAdjacency(canonical(roleTitle));
  return { text, roleTokens: new Set(tokens(expandedRole)) };
}

export function scoreResume(resume: MatchableResume, profile: RecruiterProfile): number {
  const query = matchQuery(profile);
  const queryTokens = new Set(tokens(query.text));
  let score = 0;

  for (const tag of resume.tags || []) {
    const tagCanonical = canonical(tag);
    if (!tagCanonical) continue;
    const tagTokens = tokens(tagCanonical);
    if (!tagTokens.length) continue;

    if (query.text.includes(tagCanonical)) {
      score += 4 + Math.min(tagTokens.length, 3) * 0.5;
    } else if (tagTokens.length >= 2 && tagTokens.every((token) => queryTokens.has(token))) {
      score += 2.5;
    } else if (tagTokens.length === 1 && queryTokens.has(tagTokens[0])) {
      score += 1;
    }
  }

  const titleTokens = new Set(tokens(resume.title || ''));
  for (const token of titleTokens) {
    if (query.roleTokens.has(token)) score += 2.5;
  }

  // Tags are much more reliable than free-text title words; a title match alone should still count.
  return Math.round(score * 100) / 100;
}

export function matchResume<T extends MatchableResume>(
  resumes: T[],
  profile: RecruiterProfile
): { resume: T; score: number } | null {
  if (!resumes.length) return null;
  const scored = resumes
    .map((resume) => ({ resume, score: scoreResume(resume, profile) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aTime = a.resume.uploadedAt ? new Date(a.resume.uploadedAt).getTime() : 0;
      const bTime = b.resume.uploadedAt ? new Date(b.resume.uploadedAt).getTime() : 0;
      return bTime - aTime;
    });

  const best = scored[0];
  if (best.score > 0) return best;

  // Fallback: prefer the dedicated general resume by slug, then a tagged general, then first.
  const general =
    resumes.find((resume) => resume.slug === 'general') ||
    resumes.find((resume) => (resume.tags || []).some((tag) => canonical(tag) === 'general'));
  return { resume: general || resumes[0], score: 0 };
}
