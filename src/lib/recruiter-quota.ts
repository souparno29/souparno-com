import { createHmac } from 'node:crypto';
import { get, put } from '@vercel/blob';

const USAGE_PREFIX = 'recruiter-usage/';

function envNumber(name: string, fallback: number, min = 0): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= min ? raw : fallback;
}

export function quotaConfig() {
  return {
    sessionLlmLimit: envNumber('RECRUITER_SESSION_LLM_LIMIT', 3, 0),
    sessionMessageLimit: envNumber('RECRUITER_SESSION_MESSAGE_LIMIT', 12, 1),
    ipDailyLlmLimit: envNumber('RECRUITER_IP_DAILY_LLM_LIMIT', 20, 0),
    dailyLlmLimit: envNumber('RECRUITER_DAILY_LLM_LIMIT', 40, 0),
    dailyBudgetUsd: envNumber('RECRUITER_DAILY_BUDGET_USD', 0.1, 0),
    monthlyBudgetUsd: envNumber('RECRUITER_MONTHLY_BUDGET_USD', 2, 0),
  };
}

export function chatEnabled(): boolean {
  return String(process.env.RECRUITER_CHAT_ENABLED || 'true').toLowerCase() !== 'false';
}

export function hashIp(ip: string): string {
  const secret = (process.env.AUTH_SECRET || 'souparno-recruiter').trim();
  return createHmac('sha256', secret).update(`ip:${ip || 'unknown'}`).digest('hex').slice(0, 32);
}

function dayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function monthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

interface UsageRecord {
  date?: string;
  month?: string;
  llmCalls: number;
  costUsd: number;
}

async function readUsage(pathname: string): Promise<UsageRecord> {
  try {
    const result = await get(pathname, { access: 'private', useCache: false });
    if (!result || !result.stream) return { llmCalls: 0, costUsd: 0 };
    const parsed = JSON.parse(await new Response(result.stream).text()) as Partial<UsageRecord>;
    return {
      llmCalls: Number(parsed.llmCalls) || 0,
      costUsd: Number(parsed.costUsd) || 0,
    };
  } catch {
    return { llmCalls: 0, costUsd: 0 };
  }
}

async function writeUsage(pathname: string, record: UsageRecord): Promise<void> {
  await put(pathname, JSON.stringify({ ...record, updatedAt: new Date().toISOString() }, null, 2), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
}

export interface QuotaResult {
  allowed: boolean;
  reason?: string;
  message?: string;
}

export async function consumeLlmQuota(input: { ipHash: string; sessionLlmCalls: number }): Promise<QuotaResult> {
  if (!chatEnabled()) {
    return { allowed: false, reason: 'disabled', message: 'The AI fit-check is paused right now. Use the contact form on this site (/#contact) and I’ll take a look.' };
  }

  const cfg = quotaConfig();
  if (input.sessionLlmCalls >= cfg.sessionLlmLimit) {
    return {
      allowed: false,
      reason: 'session',
      message: `This chat has used its ${cfg.sessionLlmLimit} AI extraction${cfg.sessionLlmLimit === 1 ? '' : 's'}. Use the contact form on this site (/#contact) and I’ll pick it up from there.`,
    };
  }

  const now = new Date();
  const day = dayKey(now);
  const month = monthKey(now);
  const globalDayPath = `${USAGE_PREFIX}global/day-${day}.json`;
  const globalMonthPath = `${USAGE_PREFIX}global/month-${month}.json`;
  const ipDayPath = `${USAGE_PREFIX}ip/${input.ipHash}/day-${day}.json`;

  try {
    const [globalDay, globalMonth, ipDay] = await Promise.all([
      readUsage(globalDayPath),
      readUsage(globalMonthPath),
      readUsage(ipDayPath),
    ]);

    if (input.ipHash && ipDay.llmCalls >= cfg.ipDailyLlmLimit) {
      return {
        allowed: false,
        reason: 'ip',
        message: 'I’ve reached today’s AI fit-check limit from your network. Use the contact form on this site (/#contact) and I’ll take a look directly.',
      };
    }
    if (globalDay.llmCalls >= cfg.dailyLlmLimit) {
      return {
        allowed: false,
        reason: 'daily-calls',
        message: 'I’ve reached today’s AI fit-check limit. Use the contact form on this site (/#contact) and I’ll take a look directly.',
      };
    }
    if (globalDay.costUsd >= cfg.dailyBudgetUsd || globalMonth.costUsd >= cfg.monthlyBudgetUsd) {
      return {
        allowed: false,
        reason: 'budget',
        message: 'I’ve reached my AI usage budget for this period. Use the contact form on this site (/#contact) and I’ll take a look directly.',
      };
    }

    // Increment before the model call so concurrent requests cannot exceed the caps.
    await Promise.all([
      writeUsage(globalDayPath, { llmCalls: globalDay.llmCalls + 1, costUsd: globalDay.costUsd }),
      writeUsage(globalMonthPath, { llmCalls: globalMonth.llmCalls + 1, costUsd: globalMonth.costUsd }),
      writeUsage(ipDayPath, { llmCalls: ipDay.llmCalls + 1, costUsd: ipDay.costUsd }),
    ]);
    return { allowed: true };
  } catch (error) {
    console.error('[recruiter] quota storage failed:', error instanceof Error ? error.message : 'unknown');
    return {
      allowed: false,
      reason: 'storage',
      message: 'The AI fit-check is temporarily unavailable. Use the contact form on this site (/#contact) and I’ll take a look directly.',
    };
  }
}

export async function recordLlmCost(costUsd: number): Promise<void> {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return;
  const now = new Date();
  const day = dayKey(now);
  const month = monthKey(now);
  const globalDayPath = `${USAGE_PREFIX}global/day-${day}.json`;
  const globalMonthPath = `${USAGE_PREFIX}global/month-${month}.json`;
  try {
    const [globalDay, globalMonth] = await Promise.all([readUsage(globalDayPath), readUsage(globalMonthPath)]);
    await Promise.all([
      writeUsage(globalDayPath, { llmCalls: globalDay.llmCalls, costUsd: Math.round((globalDay.costUsd + costUsd) * 1e6) / 1e6 }),
      writeUsage(globalMonthPath, { llmCalls: globalMonth.llmCalls, costUsd: Math.round((globalMonth.costUsd + costUsd) * 1e6) / 1e6 }),
    ]);
  } catch (error) {
    console.error('[recruiter] failed to record LLM cost:', error instanceof Error ? error.message : 'unknown');
  }
}
