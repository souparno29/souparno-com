/**
 * Server-side Calendly integration for the recruiter fit check.
 *
 * With CALENDLY_ACCESS_TOKEN configured, positive results list real available
 * 30-minute slots and the chatbot books the chosen slot through the Calendly
 * Scheduling API (POST /invitees). The public booking link remains the fallback
 * whenever the token is absent, lacks scope, the event type can't be resolved,
 * or no availability is returned. The token never reaches the browser.
 */

const CALENDLY_API = 'https://api.calendly.com';
const TIMEOUT_MS = 8000;
const CACHE_MS = 10 * 60 * 1000;
const BACKOFF_MS = 5 * 60 * 1000;
const LOOKAHEAD_DAYS = 14;
const MAX_SLOTS = 6;

interface EventTypeInfo {
  uri: string;
  schedulingUrl: string;
  expiresAt: number;
}

export interface BookingOptions {
  slots: string[];
  fallbackUrl: string | null;
}

export interface BookingConfirmation {
  startTime: string;
  cancelUrl: string | null;
  rescheduleUrl: string | null;
}

export class CalendlyError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'CalendlyError';
    this.status = status;
  }
}

let eventTypeCache: EventTypeInfo | null = null;
let authBackoffUntil = 0;
let availabilityCache: { eventUri: string; slots: string[]; expiresAt: number } | null = null;

function accessToken(): string {
  return (process.env.CALENDLY_ACCESS_TOKEN || '').trim();
}

function publicFallbackUrl(): string | null {
  const raw = (process.env.RECRUITER_BOOKING_URL || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeUrl(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, '').toLowerCase()}`;
  } catch {
    return raw.toLowerCase().replace(/\/+$/, '');
  }
}

async function calendlyFetch(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const token = accessToken();
  if (!token) throw new CalendlyError('Calendly is not configured.', 503);
  const response = await fetch(`${CALENDLY_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {}
  if (!response.ok) {
    const detail = String((data.message as string) || (data.title as string) || '').slice(0, 200);
    const error = new CalendlyError(`calendly_http_${response.status}${detail ? ': ' + detail : ''}`, response.status);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return data;
}

async function resolveEventType(): Promise<EventTypeInfo | null> {
  if (!accessToken() || Date.now() < authBackoffUntil) return null;
  if (eventTypeCache && eventTypeCache.expiresAt > Date.now()) return eventTypeCache;

  try {
    const me = await calendlyFetch('/users/me');
    const resource = (me.resource || {}) as { uri?: string };
    if (!resource.uri) throw new CalendlyError('No Calendly user URI', 502);

    const list = await calendlyFetch(`/event_types?user=${encodeURIComponent(resource.uri)}&active=true&count=100`);
    const collection = Array.isArray(list.collection) ? (list.collection as Array<Record<string, unknown>>) : [];
    const active = collection.filter(
      (event) => event.active !== false && typeof event.uri === 'string' && typeof event.scheduling_url === 'string'
    );
    const wanted = normalizeUrl(publicFallbackUrl() || '');
    let chosen = wanted
      ? active.find((event) => normalizeUrl(event.scheduling_url) === wanted)
      : undefined;
    if (!chosen) chosen = active.find((event) => Number(event.duration) === 30);
    if (!chosen) chosen = active[0];
    if (!chosen) throw new CalendlyError('No active Calendly event type found', 404);

    eventTypeCache = {
      uri: String(chosen.uri),
      schedulingUrl: String(chosen.scheduling_url),
      expiresAt: Date.now() + CACHE_MS,
    };
    return eventTypeCache;
  } catch (error) {
    if (error instanceof CalendlyError && (error.status === 401 || error.status === 403)) {
      authBackoffUntil = Date.now() + BACKOFF_MS;
    }
    console.error('[calendly] event type lookup failed:', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

async function fetchAvailableSlots(eventUri: string, useCache = true): Promise<string[]> {
  if (useCache && availabilityCache && availabilityCache.eventUri === eventUri && availabilityCache.expiresAt > Date.now()) {
    return availabilityCache.slots;
  }
  const start = new Date(Date.now() + 10 * 60 * 1000);
  const end = new Date(Date.now() + LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);
  const data = await calendlyFetch(
    `/event_type_available_times?event_type=${encodeURIComponent(eventUri)}&start_time=${encodeURIComponent(start.toISOString())}&end_time=${encodeURIComponent(end.toISOString())}`
  );
  const collection = Array.isArray(data.collection) ? (data.collection as Array<Record<string, unknown>>) : [];
  const now = Date.now();
  const seen = new Set<number>();
  const slots: string[] = [];
  for (const entry of collection) {
    if (entry.status !== 'available') continue;
    if (typeof entry.invitees_remaining === 'number' && entry.invitees_remaining <= 0) continue;
    const raw = typeof entry.start_time === 'string' ? entry.start_time : '';
    const timestamp = Date.parse(raw);
    if (!Number.isFinite(timestamp) || timestamp <= now || seen.has(timestamp)) continue;
    seen.add(timestamp);
    slots.push(new Date(timestamp).toISOString());
    if (slots.length >= MAX_SLOTS) break;
  }
  slots.sort((a, b) => Date.parse(a) - Date.parse(b));
  availabilityCache = { eventUri, slots, expiresAt: Date.now() + 60 * 1000 };
  return slots;
}

export async function getBookingOptions(): Promise<BookingOptions> {
  const fallbackUrl = publicFallbackUrl();
  if (!accessToken()) return { slots: [], fallbackUrl };
  const event = await resolveEventType();
  if (!event) return { slots: [], fallbackUrl };
  try {
    const slots = await fetchAvailableSlots(event.uri);
    return { slots, fallbackUrl: event.schedulingUrl || fallbackUrl };
  } catch (error) {
    console.error('[calendly] availability lookup failed:', error instanceof Error ? error.message : 'unknown');
    return { slots: [], fallbackUrl: event.schedulingUrl || fallbackUrl };
  }
}

export async function isSlotAvailable(slot: string): Promise<boolean> {
  const target = Date.parse(slot);
  if (!Number.isFinite(target)) return false;
  if (!accessToken()) return false;
  const event = await resolveEventType();
  if (!event) return false;
  try {
    const slots = await fetchAvailableSlots(event.uri, false);
    return slots.some((item) => Date.parse(item) === target);
  } catch (error) {
    console.error('[calendly] slot validation failed:', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

export async function bookMeeting(input: {
  slot: string;
  name: string;
  email: string;
  timezone: string;
}): Promise<BookingConfirmation> {
  if (!accessToken()) throw new CalendlyError('Calendly booking is not configured.', 503);
  const event = await resolveEventType();
  if (!event) throw new CalendlyError('Calendly event type could not be resolved.', 503);

  // Confirm the slot is still offered before creating the invitee.
  const available = await isSlotAvailable(input.slot);
  if (!available) throw new CalendlyError('That time is no longer available.', 409);

  const created = await calendlyFetch('/invitees', {
    method: 'POST',
    body: JSON.stringify({
      event_type: event.uri,
      start_time: input.slot,
      invitee: {
        name: input.name,
        email: input.email,
        timezone: input.timezone,
      },
    }),
  });
  const resource = (created.resource || {}) as Record<string, unknown>;
  availabilityCache = null;
  return {
    startTime: input.slot,
    cancelUrl: typeof resource.cancel_url === 'string' ? resource.cancel_url : null,
    rescheduleUrl: typeof resource.reschedule_url === 'string' ? resource.reschedule_url : null,
  };
}
