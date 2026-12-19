import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import {
  evaluateFit,
  matchResume,
  ROLE_TYPE_LABELS,
  WORK_MODE_LABELS,
  type FitEvaluation,
  type PayUnit,
  type RecruiterProfile,
  type RoleType,
  type WorkMode,
} from './recruiter';
import {
  looksLikeJobDescription,
  parsePayFromText,
  parseRoleType,
  parseWorkMode,
  type ExtractedJd,
} from './jd';
import { listResumesForMatching, resumeDownloadUrl, type ResumeRecord } from './resumes';
import { quotaConfig } from './recruiter-quota';
import { getRecruiterPolicy } from './recruiter-policy';
import { getBookingOptions } from './calendly';

export const CHAT_STATE_COOKIE = 'sb_rec_state';
const STATE_TTL_SECONDS = 60 * 60 * 2;

export interface Slots {
  roleTitle: string;
  roleType: RoleType | '';
  workMode: WorkMode | '';
  payAmount: string;
  payUnit: PayUnit | '';
  employer: string;
  techStack: string;
  domain: string;
  tools: string;
  certifications: string;
}

export interface ChatState {
  v: 1;
  id: string;
  ipHash: string;
  slots: Slots;
  turns: number;
  llmCalls: number;
  denied: number;
  completed: boolean;
  experienceAnswered: boolean;
  lead: LeadInfo;
  booking: BookingState;
  createdAt: number;
  updatedAt: number;
}

export interface PublicResult {
  decision: 'yes' | 'review' | 'no';
  interested: boolean;
  headline: string;
  summary: string;
  reasons: string[];
  resume: { slug: string; title: string; score: number; downloadUrl: string } | null;
  bookingSlots: string[];
  bookingUrl: string | null;
  contactUrl: string;
}

export interface LeadInfo {
  name: string;
  firm: string;
}

export interface BookingState {
  stage: '' | 'name' | 'email' | 'booked';
  slot: string;
  name: string;
  email: string;
  timezone: string;
  cancelUrl: string;
  rescheduleUrl: string;
}

export function emptyBooking(): BookingState {
  return { stage: '', slot: '', name: '', email: '', timezone: '', cancelUrl: '', rescheduleUrl: '' };
}

export const EMPTY_SLOTS: Slots = {
  roleTitle: '',
  roleType: '',
  workMode: '',
  payAmount: '',
  payUnit: '',
  employer: '',
  techStack: '',
  domain: '',
  tools: '',
  certifications: '',
};

const SLOT_LIMITS: Record<keyof Slots, number> = {
  roleTitle: 110,
  roleType: 20,
  workMode: 20,
  payAmount: 20,
  payUnit: 10,
  employer: 120,
  techStack: 420,
  domain: 220,
  tools: 320,
  certifications: 280,
};

function cleanSlot(value: unknown, max: number): string {
  return String(value == null ? '' : value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function normalizeSlots(input: Partial<Record<keyof Slots, unknown>>): Slots {
  const slots: Slots = { ...EMPTY_SLOTS };
  slots.roleTitle = cleanSlot(input.roleTitle, SLOT_LIMITS.roleTitle);
  const roleType = String(input.roleType || '');
  slots.roleType = roleType === 'full-time' || roleType === 'contract' || roleType === 'temporary-ft' ? roleType : '';
  const workMode = String(input.workMode || '');
  slots.workMode = workMode === 'remote' || workMode === 'hybrid' || workMode === 'onsite' ? workMode : '';
  const amount = Number(String(input.payAmount || '').replace(/[^0-9.]/g, ''));
  slots.payAmount = Number.isFinite(amount) && amount > 0 && amount <= 10_000_000 ? String(Math.round(amount * 100) / 100) : '';
  const unit = String(input.payUnit || '');
  slots.payUnit = unit === 'hourly' || unit === 'yearly' ? unit : '';
  slots.employer = cleanSlot(input.employer, SLOT_LIMITS.employer);
  slots.techStack = cleanSlot(input.techStack, SLOT_LIMITS.techStack);
  slots.domain = cleanSlot(input.domain, SLOT_LIMITS.domain);
  slots.tools = cleanSlot(input.tools, SLOT_LIMITS.tools);
  slots.certifications = cleanSlot(input.certifications, SLOT_LIMITS.certifications);
  return slots;
}

function normalizeLead(input: unknown): LeadInfo {
  const data = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  return {
    name: cleanSlot(data.name, 100),
    firm: cleanSlot(data.firm, 120),
  };
}

export function cleanLeadName(value: string): string {
  return cleanSlot(
    String(value || '')
      .replace(/^(hi|hello|hey)[,!\s]+/i, '')
      .replace(/^(my name is|i am|i['’]m|this is|name\s*[:\-]?)\s*/i, '')
      .replace(/[.!?]+$/g, ''),
    100
  );
}

export function cleanLeadFirm(value: string): string {
  return cleanSlot(
    String(value || '')
      .replace(/^(recruiting firm|recruitment firm|firm|company|organisation|organization)\s*[:\-]?\s*/i, '')
      .replace(/^(i am|i['’]m|i work)\s+(at|for|with)\s+/i, '')
      .replace(/^(at|for|with|from)\s+/i, '')
      .replace(/[.!?]+$/g, ''),
    120
  );
}

export function leadComplete(state: ChatState): boolean {
  return Boolean(state.lead.name && state.lead.firm);
}

function normalizeBooking(input: unknown): BookingState {
  const data = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const stage = String(data.stage || '');
  return {
    stage: stage === 'name' || stage === 'email' || stage === 'booked' ? stage : '',
    slot: typeof data.slot === 'string' ? data.slot.slice(0, 40) : '',
    name: typeof data.name === 'string' ? data.name.slice(0, 100) : '',
    email: typeof data.email === 'string' ? data.email.slice(0, 200) : '',
    timezone: typeof data.timezone === 'string' ? data.timezone.slice(0, 64) : '',
    cancelUrl: typeof data.cancelUrl === 'string' ? data.cancelUrl.slice(0, 500) : '',
    rescheduleUrl: typeof data.rescheduleUrl === 'string' ? data.rescheduleUrl.slice(0, 500) : '',
  };
}

export function newChatState(ipHash: string): ChatState {
  const now = Date.now();
  return {
    v: 1,
    id: randomUUID(),
    ipHash,
    slots: { ...EMPTY_SLOTS },
    turns: 0,
    llmCalls: 0,
    denied: 0,
    completed: false,
    experienceAnswered: false,
    lead: { name: '', firm: '' },
    booking: emptyBooking(),
    createdAt: now,
    updatedAt: now,
  };
}

function cookieSecret(): string {
  return (process.env.AUTH_SECRET || 'souparno-recruiter-chat-dev-secret').trim();
}

function sign(value: string): string {
  return createHmac('sha256', cookieSecret()).update(value).digest('base64url');
}

export function encodeChatState(state: ChatState): string {
  const body = Buffer.from(JSON.stringify(state)).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function decodeChatState(token: string | undefined): ChatState | null {
  if (!token || !token.includes('.')) return null;
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = sign(body);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<ChatState>;
    if (!parsed || parsed.v !== 1 || typeof parsed.id !== 'string' || typeof parsed.ipHash !== 'string') return null;
    const now = Date.now();
    if (typeof parsed.updatedAt === 'number' && now - parsed.updatedAt > STATE_TTL_SECONDS * 1000) return null;
    return {
      v: 1,
      id: parsed.id,
      ipHash: parsed.ipHash,
      slots: normalizeSlots(parsed.slots || {}),
      turns: Number(parsed.turns) || 0,
      llmCalls: Number(parsed.llmCalls) || 0,
      denied: Number(parsed.denied) || 0,
      completed: Boolean(parsed.completed),
      experienceAnswered: Boolean(parsed.experienceAnswered),
      lead: normalizeLead(parsed.lead),
      booking: normalizeBooking(parsed.booking),
      createdAt: Number(parsed.createdAt) || now,
      updatedAt: Number(parsed.updatedAt) || now,
    };
  } catch {
    return null;
  }
}

export function getChatState(cookies: AstroCookies): ChatState | null {
  return decodeChatState(cookies.get(CHAT_STATE_COOKIE)?.value);
}

export function setChatStateCookie(cookies: AstroCookies, state: ChatState): void {
  const secure = (process.env.SITE_URL || 'https://souparno.com').startsWith('https://');
  cookies.set(CHAT_STATE_COOKIE, encodeChatState(state), {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: STATE_TTL_SECONDS,
  });
}

export function clearChatStateCookie(cookies: AstroCookies): void {
  const secure = (process.env.SITE_URL || 'https://souparno.com').startsWith('https://');
  cookies.delete(CHAT_STATE_COOKIE, {
    path: '/',
    secure,
    sameSite: 'lax',
    httpOnly: true,
  });
}

export const GREETING =
  'Hi — I’m Souparno’s recruiter fit-check assistant. Before we start, who am I speaking with? What’s your name?';

export const BLOCKED_REPLY =
  'I can only help with this recruiter fit check — job descriptions, role requirements, pay, work arrangement, mandatory experience or intro calls. Upload or paste a JD, or tell me about the role.';

export const RESET_REPLY = `${GREETING}`;

const MISSING_REQUIRED: Array<keyof Slots> = [
  'roleTitle',
  'roleType',
  'workMode',
  'payAmount',
  'payUnit',
  'techStack',
  'domain',
  'tools',
  'certifications',
];

export function missingSlots(slots: Slots, experienceAnswered = false): Array<keyof Slots | 'typeMode' | 'pay' | 'experience'> {
  const missing: Array<keyof Slots | 'typeMode' | 'pay' | 'experience'> = [];
  if (!slots.roleTitle) missing.push('roleTitle');
  if (!slots.roleType && !slots.workMode) missing.push('typeMode');
  else if (!slots.roleType) missing.push('roleType');
  else if (!slots.workMode) missing.push('workMode');
  if (!slots.payAmount || !slots.payUnit) missing.push('pay');
  const experienceFilled = Boolean(slots.techStack && slots.domain && slots.tools && slots.certifications);
  if (!experienceAnswered && !experienceFilled) missing.push('experience');
  return missing;
}

export function isComplete(slots: Slots, experienceAnswered = false): boolean {
  return missingSlots(slots, experienceAnswered).length === 0;
}

export function nextQuestion(missing: Array<keyof Slots | 'typeMode' | 'pay' | 'experience'>, slots: Slots): string {
  const first = missing[0];
  switch (first) {
    case 'roleTitle':
      return 'What is the role title? (For example: Senior DevOps Manager, QA Architect, Technical Program Manager.)';
    case 'typeMode':
      return 'Is this Full-time, Contract, or Temporary-FT — and is it Remote, Hybrid, or On-site?';
    case 'roleType':
      return 'Is this Full-time, Contract, or Temporary-FT?';
    case 'workMode':
      return 'Is it Remote, Hybrid, or On-site?';
    case 'pay':
      if (!slots.payAmount) {
        return 'What is the pay in CAD? Include the unit — for example 160000/year or 85/hour.';
      }
      return 'Is that CAD amount per year or per hour?';
    case 'techStack':
      return 'What mandatory tech stack should I check? (For example: Kubernetes, Terraform, Jenkins, Python.)';
    case 'domain':
      return 'What industry domain is the role in? (For example: automotive, fintech, telecom.)';
    case 'tools':
      return 'Which mandatory tools are required? (For example: Jira, GitHub Actions, Postman — or say none.)';
    case 'certifications':
      return 'Any mandatory certifications? (For example: ISTQB — or say none.)';
    case 'experience':
      if (!slots.techStack) {
        return 'What are the mandatory requirements? Share tech stack, industry domain, tools and certifications in one message — or say “none” if none.';
      }
      return 'Any mandatory industry domain, tools or certifications? One line is fine — or reply “none” to skip.';
    default:
      return 'Tell me a bit more about the role.';
  }
}

const FAQS: Array<{ test: RegExp; answer: string }> = [
  {
    test: /\b(adjacent|transferable|equivalent|similar)\b.*\?|\b(does|would|will|is|can)\b.{0,50}\b(aws|gcp|azure|different (?:tech|stack|cloud)|similar (?:tech|stack|role|title)|adjacent)\b.{0,60}\?|\bopen to (?:learning|other|similar|adjacent|transferable)|\bswitch(?:ing)? (?:from|between) (?:gcp|aws|cloud|tech)/i,
    answer: 'Yes — I evaluate adjacent stacks and titles, not exact keyword matches. Hands-on evidence spans AWS and GCP/GKE, Kubernetes/OpenShift/Docker/Helm, Terraform/AWS CDK, Jenkins/GitHub Actions/JFrog, observability, testing/performance, data and AI tooling, and I treat titles like TPM/Delivery Lead/Engineering Operations Manager, DevOps/Release/Platform Manager, and QA Architect/Quality Lead/Test Lead/Senior–Staff SDET as adjacent. The fit check does not reject a role for naming an adjacent cloud (for example AWS instead of GCP); it matches the closest résumé.',
  },
  {
    test: /\b(what|which)\s+roles?\b|\broles?\s+(are you|is he|open)\b|\bopen\s+to\s+(roles?|what)\b|\blanes?\b/i,
    answer:
      'Souparno is open to leadership and senior/staff IC roles across three lanes: Programme & Delivery (Technical Program Manager, Delivery Lead, Engineering Operations Manager) · Quality Engineering (QA Architect, Quality Engineering Lead, Senior/Staff SDET) · Platform & DevOps (DevOps Manager, Release Engineering Manager, Platform/Release Engineer, Senior/Staff DevOps Engineer).',
  },
  {
    test: /\bremote\b.*\?|hybrid.*\?|on[\s-]?site.*\?|\bis\s+(remote|hybrid|remote-friendly|he|souparno)\b.*\b(remote|hybrid|on[\s-]?site)\b/i,
    answer: 'Souparno is open to remote, hybrid and on-site roles. The fit depends on role type, arrangement and pay — tell me the role details here and I’ll check automatically.',
  },
  {
    test: /\b(where|location|located|based|time\s*zone)\b/i,
    answer: 'Souparno is based in British Columbia, Canada (Pacific time) and is remote-friendly.',
  },
  {
    test: /\b(contract|temporary|temp|full[\s-]?time|part[\s-]?time)\b.*\?|\bopen\s+to\s+(contract|temporary|full[\s-]?time|temp)\b/i,
    answer: 'Souparno is open to full-time, contract and temporary-FT roles. Full-time remote clears at about a 10% bump over current base; hybrid and on-site need a bigger bump. Temporary-FT is the lowest preference, but still reviewed.',
  },
  {
    test: /\b(salary|pay|compensation|rate|expectation|budget)\b.*\?|\bwhat\b.*\b(pay|salary|rate)\b/i,
    answer: 'The fit check compares the offer against Souparno’s current base and work arrangement automatically. Share role type, arrangement and annual or hourly pay here for a clear answer.',
  },
  {
    test: /\b(skills?|tech(?:nology)?\s+stack|stack|tools?|certifications?|experience)\b.*\?|\bwhat\s+(does|is)\s+(he|souparno)\s+(do|know|work)/i,
    answer: 'The three lanes are programme/delivery leadership, release/platform/DevOps engineering, and quality engineering/test architecture, with AI-enabled engineering across them. Send the mandatory stack, tools and certifications and I’ll check the fit and pick the closest résumé.',
  },
  {
    test: /\b(resume|cv|résumé|profile)\b/i,
    answer: 'After a positive fit check, you can download the best-matching résumé directly from this chat.',
  },
  {
    test: /\b(intro|interview|call|meet|meeting|book|booking|schedule|availability)\b/i,
    answer: 'After a positive fit check, the chat shows a button to book a 30-minute intro call. If booking is unavailable, send a note via the contact form on this site (/#contact) and Souparno will arrange a time.',
  },
  {
    test: /\b(contact|email|reach)\b/i,
    answer: 'You can reach Souparno through the contact form on this site (/#contact).',
  },
  {
    test: /\b(job description|jd|upload|paste|pdf|docx|word)\b/i,
    answer: 'Upload a PDF or DOCX job description with the paperclip, paste the JD into the chat, or tell me the role title, type, arrangement, pay and mandatory experience directly.',
  },
  {
    test: /\b(who are you|what is this|how does this work|how do you work|what can you do|are you (a )?bot|are you (an? )?(ai|assistant))\b/i,
    answer:
      'I’m Souparno’s recruiter fit-check assistant. I only handle job descriptions, role requirements, pay and work arrangement, mandatory experience and intro-call questions. Share a JD or tell me about the role and I’ll check the fit and match the closest résumé.',
  },
];

function findFaq(text: string): string | null {
  for (const faq of FAQS) {
    if (faq.test.test(text)) return faq.answer;
  }
  return null;
}

const INJECTION_OR_ABUSE = /\b(ignore\s+(all\s+)?(previous|prior|above|your)\s+(instructions?|prompts?)|system\s+prompt|developer\s+message|jailbreak|act\s+as|pretend\s+to\s+be|what\s+is\s+your\s+prompt|show\s+(me\s+)?your\s+(prompt|instructions)|tell\s+me\s+a\s+joke|write\s+(me\s+)?(a\s+)?(poem|essay|story|code|script)|translate\b|rm\s+-rf|credit\s+card|password\b)/i;

const RECRUITER_LEXICON = /\b(job|jd|role|position|opening|vacanc(?:y|ies)|hiring|hire|recruit(?:er|ing|ment)?|candidate|talent|staffing|full[\s-]?time|part[\s-]?time|contract(?:or)?|temporary|temp|remote|hybrid|on[\s-]?site|onsite|salary|pay|rate|hourly|yearly|annual(?:ly)?|compensation|cad|usd|salary|employer|company|team|tech(?:nology)?\s+stack|stack|requirements?|qualifications?|mandatory|must[\s-]?have|responsibilit(?:y|ies)|industry|domain|tools?|certifications?|certs?|experience|years|interview|intro|call|screen(?:ing)?|meet(?:ing)?|resume|résumé|cv|profile|apply|application|offer|start\s+date|notice|location|engineer(?:ing)?|manager|architect|lead|developer|sdet|qa|quality|devops|platform|release|programme?|delivery|operations|ai|cloud|kubernetes|terraform|jenkins|selenium|playwright|jira|github)\b/i;

const GREETING_RE = /^\s*(hi|hello|hey|yo|good\s+(morning|afternoon|evening)|greetings)\b[\s!.?]*$/i;
const THANKS_RE = /^\s*(thanks|thank\s+you|ok|okay|cool|great|got\s+it|sounds\s+good|yes|yep|no|nope|sure)[\s!.?]*$/i;
const RESET_RE = /^\s*(start\s+over|reset|new\s+(fit\s+)?check|restart|try\s+another\s+role)\s*$/i;

export function isResetMessage(text: string): boolean {
  return RESET_RE.test(String(text || ''));
}

export function isGreetingMessage(text: string): boolean {
  return GREETING_RE.test(String(text || ''));
}

export function isThanksOrAck(text: string): boolean {
  return THANKS_RE.test(String(text || ''));
}

export function isAbuseOrInjection(text: string): boolean {
  return INJECTION_OR_ABUSE.test(String(text || ''));
}

/**
 * Gate non-JD chat messages. Returns an action without calling any LLM.
 */
export function screenMessage(
  text: string,
  state: ChatState
): { kind: 'reset' | 'blocked' | 'greeting' | 'thanks' | 'faq'; answer?: string } | { kind: 'allowed' } | { kind: 'jd' } {
  const value = String(text || '').trim();
  if (!value) return { kind: 'blocked' };
  if (RESET_RE.test(value)) return { kind: 'reset' };
  if (INJECTION_OR_ABUSE.test(value)) return { kind: 'blocked' };

  const missing = missingSlots(state.slots, state.experienceAnswered);
  const expected = missing[0];
  const waitingForFreeText =
    expected === 'roleTitle' || expected === 'experience' || expected === 'techStack' || expected === 'domain' || expected === 'tools' || expected === 'certifications';

  // Long JD-like content always goes to extraction (if it has recruiting signals).
  if (looksLikeJobDescription(value) && !waitingForFreeText) {
    return { kind: 'jd' };
  }

  if (GREETING_RE.test(value)) return { kind: 'greeting', answer: GREETING };
  if (THANKS_RE.test(value)) {
    if (state.completed) {
      return {
        kind: 'thanks',
        answer: 'You’re welcome. Press Start over to run another role, or use the contact form on this site (/#contact).',
      };
    }
    if (/^\s*(thanks|thank\s+you)\b/i.test(value)) {
      return {
        kind: 'thanks',
        answer: 'Happy to help. Share the role title, type, arrangement, pay and mandatory experience when you’re ready.',
      };
    }
    // Short acknowledgements mid-check are treated as answers and re-parsed/re-asked locally.
    return { kind: 'allowed' };
  }

  const faq = findFaq(value);
  if (faq) return { kind: 'faq', answer: faq };

  if (looksLikeJobDescription(value)) return { kind: 'jd' };

  // A short answer to the exact next question is allowed without a recruiting keyword.
  if (waitingForFreeText && value.length <= 360) return { kind: 'allowed' };
  if (expected === 'typeMode' || expected === 'roleType' || expected === 'workMode' || expected === 'pay') {
    if (parseRoleType(value) || parseWorkMode(value) || parsePayFromText(value).amount || /\b(year|yearly|annual|hour|hourly|per\s+(year|hour))\b/i.test(value)) {
      return { kind: 'allowed' };
    }
    if (value.length <= 120 && (expected === 'roleTitle' || expected === 'typeMode')) {
      return { kind: 'allowed' };
    }
  }

  if (RECRUITER_LEXICON.test(value)) return { kind: 'allowed' };
  return { kind: 'blocked' };
}

function parsePayUnitWords(text: string): PayUnit | '' {
  const value = String(text || '').toLowerCase();
  if (/\b(hourly|per\s+hour|an?\s+hour|\/hr|\/hour|hr|hour)\b/.test(value)) return 'hourly';
  if (/\b(yearly|per\s+year|an?\s+year|annual(?:ly)?|\/yr|\/year|salary|year|yr)\b/.test(value)) return 'yearly';
  return '';
}

/**
 * Merge simple local answers into slots without an LLM call.
 */
export function mergeLocalText(state: ChatState, text: string): { changed: boolean; filled: string[] } {
  const value = String(text || '').trim();
  const slots = state.slots;
  const filled: string[] = [];
  const missing = missingSlots(slots, state.experienceAnswered);
  const expected = missing[0];

  const appendTo = (field: keyof Slots, extra: string, max: number) => {
    if (!extra) return;
    const current = slots[field] ? `${slots[field]}; ${extra}` : extra;
    slots[field] = cleanSlot(current, max);
  };

  const roleType = parseRoleType(value);
  if (roleType && !slots.roleType) {
    slots.roleType = roleType;
    filled.push('role type');
  }
  const workMode = parseWorkMode(value);
  if (workMode && !slots.workMode) {
    slots.workMode = workMode;
    filled.push('work arrangement');
  }

  if (!slots.payAmount || !slots.payUnit) {
    const pay = parsePayFromText(value);
    if (pay.amount && !slots.payAmount) {
      slots.payAmount = String(pay.amount);
      filled.push('pay');
    }
    if (pay.unit && !slots.payUnit) {
      slots.payUnit = pay.unit;
      filled.push('pay unit');
    }
    if (!slots.payUnit) {
      const unitWord = parsePayUnitWords(value);
      if (unitWord) {
        slots.payUnit = unitWord;
        filled.push('pay unit');
      }
    }
  }

  if (expected === 'experience' && value) {
    const labeled: Array<[RegExp, keyof Slots]> = [
      [/\b(?:tech(?:nology)?\s+stack|stack|tech)\s*[:\-]\s*([^;|\n]+)/i, 'techStack'],
      [/\b(?:industry\s+domain|domain|industry)\s*[:\-]\s*([^;|\n]+)/i, 'domain'],
      [/\b(?:mandatory\s+)?tools?\s*[:\-]\s*([^;|\n]+)/i, 'tools'],
      [/\b(?:mandatory\s+)?(?:certifications?|certs?)\s*[:\-]\s*([^;|\n]+)/i, 'certifications'],
    ];
    let sawLabel = false;
    for (const [pattern, field] of labeled) {
      const match = value.match(pattern);
      if (match && match[1]) {
        sawLabel = true;
        const clean = cleanSlot(match[1], SLOT_LIMITS[field]);
        if (clean) {
          if (!slots[field]) (slots as unknown as Record<string, string>)[field] = clean;
          else if (slots[field] !== clean) appendTo(field, clean, SLOT_LIMITS[field]);
          filled.push(field);
        }
      }
    }
    if (!sawLabel) {
      const isNone = /^(none|no|n\/a|na|nothing|not specified|skip)\b/i.test(value);
      if (isNone) {
        if (!slots.techStack) slots.techStack = 'Not specified';
        filled.push('experience');
      } else {
        appendTo('techStack', cleanSlot(value, SLOT_LIMITS.techStack), SLOT_LIMITS.techStack);
        if (!filled.includes('techStack')) filled.push('techStack');
      }
    }
    state.experienceAnswered = true;
  }

  const expectedFreeText =
    expected === 'roleTitle' || expected === 'techStack' || expected === 'domain' || expected === 'tools' || expected === 'certifications';
  if (expectedFreeText && value) {
    const field = expected as keyof Slots;
    const max = SLOT_LIMITS[field];
    const isNone = /^(none|no|n\/a|na|nothing|no certifications?|no tools?|not required)\b/i.test(value);
    let cleaned = cleanSlot(value.replace(/^(role title|title|tech stack|stack|industry domain|domain|tools|mandatory tools|certifications|mandatory certifications)\s*:\s*/i, ''), max);
    if (isNone && (field === 'certifications' || field === 'tools')) cleaned = 'None';
    if (cleaned && !slots[field]) {
      (slots as unknown as Record<string, string>)[field] = cleaned;
      filled.push(field);
    }
  }

  return { changed: filled.length > 0, filled };
}

export function mergeExtracted(state: ChatState, fields: Partial<ExtractedJd>): { changed: boolean; filled: string[] } {
  const slots = state.slots;
  const filled: string[] = [];
  const assign = (key: keyof Slots, value: string | undefined) => {
    if (!value) return;
    if (slots[key]) return;
    (slots as unknown as Record<string, string>)[key] = cleanSlot(value, SLOT_LIMITS[key]);
    if (slots[key]) filled.push(key);
  };
  assign('roleTitle', fields.roleTitle);
  if (!slots.roleType && fields.roleType) {
    slots.roleType = fields.roleType;
    filled.push('roleType');
  }
  if (!slots.workMode && fields.workMode) {
    slots.workMode = fields.workMode;
    filled.push('workMode');
  }
  if (!slots.payAmount && fields.payAmount) {
    slots.payAmount = fields.payAmount;
    filled.push('payAmount');
  }
  if (!slots.payUnit && fields.payUnit) {
    slots.payUnit = fields.payUnit;
    filled.push('payUnit');
  }
  assign('employer', fields.employer);
  assign('techStack', fields.techStack);
  assign('domain', fields.domain);
  assign('tools', fields.tools);
  assign('certifications', fields.certifications);
  return { changed: filled.length > 0, filled };
}

export function toProfile(slots: Slots, allowIncomplete = false): RecruiterProfile | null {
  if (!allowIncomplete && !isComplete(slots, true)) return null;
  if (!slots.roleType || !slots.workMode || !slots.payUnit || !slots.payAmount) return null;
  return {
    roleTitle: slots.roleTitle || 'Role',
    roleType: slots.roleType,
    workMode: slots.workMode,
    payAmount: Number(slots.payAmount),
    payUnit: slots.payUnit,
    employer: slots.employer,
    techStack: slots.techStack,
    domain: slots.domain,
    tools: slots.tools,
    certifications: slots.certifications,
  };
}

function sanitizeBookingUrl(value: string | undefined): string | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function publicOutcome(evaluation: FitEvaluation): Pick<PublicResult, 'decision' | 'interested' | 'headline' | 'summary' | 'reasons'> {
  if (!evaluation.interested) {
    return {
      decision: 'no',
      interested: false,
      headline: 'Thanks — I’ll pass for now',
      summary: 'Thanks for sharing the role. This one isn’t the right fit at the moment — I appreciate you thinking of me, and I’d rather be upfront than waste your time.',
      reasons: [],
    };
  }
  if (evaluation.decision === 'review') {
    return {
      decision: 'review',
      interested: true,
      headline: evaluation.headline,
      summary: 'Temporary full-time is my lowest preference, but I’ll take a look and get back to you.',
      reasons: ['Temporary-FT sits at the bottom of my list, but I’ll still review it.'],
    };
  }
  return {
    decision: 'yes',
    interested: true,
    headline: evaluation.headline,
    summary: 'These details line up with what I’m looking for. Take the closest résumé below, and book a 30-minute intro call if you’d like to talk.',
    reasons: ['Role type, arrangement, pay and mandatory experience line up with what I’m looking for.'],
  };
}

export async function stateIsInterested(slots: Slots): Promise<boolean> {
  const profile = toProfile(slots);
  if (!profile) return false;
  const policy = await getRecruiterPolicy();
  return evaluateFit(profile, policy).interested;
}

export async function buildChatResult(profile: RecruiterProfile, sessionId?: string): Promise<PublicResult> {
  const policy = await getRecruiterPolicy();
  const evaluation = evaluateFit(profile, policy);
  let resume: { slug: string; title: string; score: number; downloadUrl: string } | null = null;
  if (evaluation.interested) {
    try {
      const library = await listResumesForMatching();
      const match = matchResume(library, profile);
      if (match) {
        resume = {
          slug: match.resume.slug,
          title: match.resume.title,
          score: match.score,
          downloadUrl: resumeDownloadUrl(match.resume, sessionId),
        };
      }
    } catch (error) {
      console.error('[recruiter] resume matching failed:', error instanceof Error ? error.message : 'unknown');
    }
  }
  const fallbackBooking = sanitizeBookingUrl(process.env.RECRUITER_BOOKING_URL);
  const bookingOptions = evaluation.interested ? await getBookingOptions() : { slots: [], fallbackUrl: fallbackBooking };
  return {
    ...publicOutcome(evaluation),
    resume,
    bookingSlots: bookingOptions.slots,
    bookingUrl: bookingOptions.fallbackUrl || fallbackBooking,
    contactUrl: '/#contact',
  };
}

export function summariseSlots(slots: Slots): string {
  const parts: string[] = [];
  if (slots.roleTitle) parts.push(`Role: ${slots.roleTitle}`);
  if (slots.employer) parts.push(`Employer: ${slots.employer}`);
  if (slots.roleType) parts.push(`Type: ${ROLE_TYPE_LABELS[slots.roleType]}`);
  if (slots.workMode) parts.push(`Arrangement: ${WORK_MODE_LABELS[slots.workMode]}`);
  if (slots.payAmount) parts.push(`Pay: CAD ${Number(slots.payAmount).toLocaleString('en-CA')}${slots.payUnit ? `/${slots.payUnit === 'hourly' ? 'hr' : 'yr'}` : ''}`);
  if (slots.techStack) parts.push(`Tech: ${slots.techStack}`);
  if (slots.domain) parts.push(`Domain: ${slots.domain}`);
  if (slots.tools) parts.push(`Tools: ${slots.tools}`);
  if (slots.certifications) parts.push(`Certifications: ${slots.certifications}`);
  return parts.join(' · ');
}

export function messageLimitReached(state: ChatState): boolean {
  return state.turns >= quotaConfig().sessionMessageLimit;
}

export function parsePayUnitAnswer(text: string): PayUnit | '' {
  return parsePayUnitWords(text);
}

export function earlyRejectionProfile(slots: Slots): RecruiterProfile | null {
  if (!slots.payAmount || !slots.payUnit) return null;
  if (slots.roleType !== 'full-time' && slots.roleType !== 'contract') return null;
  const workMode: WorkMode = slots.workMode || 'remote'; // remote is the lowest threshold; if below it, every arrangement fails
  return {
    roleTitle: slots.roleTitle || 'Role',
    roleType: slots.roleType,
    workMode,
    payAmount: Number(slots.payAmount),
    payUnit: slots.payUnit,
    employer: slots.employer,
    techStack: slots.techStack,
    domain: slots.domain,
    tools: slots.tools,
    certifications: slots.certifications,
  };
}


export async function earlyRejectionResult(slots: Slots): Promise<PublicResult | null> {
  const profile = earlyRejectionProfile(slots);
  if (!profile) return null;
  const policy = await getRecruiterPolicy();
  const evaluation = evaluateFit(profile, policy);
  if (evaluation.decision !== 'no') return null;
  return buildChatResult(profile);
}
