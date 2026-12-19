import type { APIRoute } from 'astro';
import { isSameOrigin, jsonResponse } from '../../../lib/auth';
import {
  extractDocumentText,
  extractJdWithLlm,
  heuristicExtract,
  JdError,
  looksLikeJobDescription,
} from '../../../lib/jd';
import {
  BLOCKED_REPLY,
  GREETING,
  RESET_REPLY,
  buildChatResult,
  cleanLeadFirm,
  cleanLeadName,
  earlyRejectionResult,
  emptyBooking,
  getChatState,
  isComplete,
  isResetMessage,
  leadComplete,
  mergeExtracted,
  mergeLocalText,
  messageLimitReached,
  missingSlots,
  newChatState,
  nextQuestion,
  screenMessage,
  setChatStateCookie,
  stateIsInterested,
  summariseSlots,
  toProfile,
  type ChatState,
} from '../../../lib/recruiter-chat';
import { chatEnabled, consumeLlmQuota, hashIp, recordLlmCost } from '../../../lib/recruiter-quota';
import { bookMeeting, CalendlyError, getBookingOptions, isSlotAvailable } from '../../../lib/calendly';
import { recordBookingAttempt, recordLeadEvaluation } from '../../../lib/audit';

function clientIp(request: Request, fallback: string): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const real = request.headers.get('x-real-ip');
  if (real) return real.trim();
  return fallback || 'unknown';
}

function isRecruiterEmail(value: string): boolean {
  return value.length > 3 && value.length <= 200 && /^[^\s@<>()[\]\\,;:]+@[^\s@<>()[\]\\,;:]+\.[A-Za-z]{2,}$/.test(value);
}

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!isSameOrigin(request)) {
    return jsonResponse({ ok: false, error: 'Request origin not allowed.' }, 403);
  }

  const length = Number(request.headers.get('content-length') || 0);
  if (length > 5 * 1024 * 1024) {
    return jsonResponse({ ok: false, error: 'The upload is too large (max 4 MB).' }, 413);
  }

  const ip = clientIp(request, (() => {
    try {
      return clientAddress || 'unknown';
    } catch {
      return 'unknown';
    }
  })());
  const ipHash = hashIp(ip);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid chat request.' }, 400);
  }

  let state = getChatState(cookies);
  if (!state || state.ipHash !== ipHash) state = newChatState(ipHash);

  const reset = String(form.get('reset') || '') === '1';
  const message = String(form.get('message') || '').trim();
  const fileEntry = form.get('file');
  const file = fileEntry instanceof File && fileEntry.size > 0 ? fileEntry : null;
  const bookingAction = String(form.get('booking_action') || '').trim();
  const slotInput = String(form.get('slot') || '').trim();
  const timezoneInput = String(form.get('timezone') || '').trim();
  const timezone = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+){1,2}$/.test(timezoneInput) && timezoneInput.length <= 64
    ? timezoneInput
    : 'America/Vancouver';

  if (reset || (!file && message && isResetMessage(message))) {
    state = newChatState(ipHash);
    setChatStateCookie(cookies, state);
    return jsonResponse({ ok: true, reply: RESET_REPLY, state: publicState(state) });
  }

  const finish = (reply: string, extra: Record<string, unknown> = {}) => {
    state.updatedAt = Date.now();
    setChatStateCookie(cookies, state);
    return jsonResponse({ ok: true, reply, state: publicState(state), ...extra });
  };

  const auditLead = async (result: { decision: 'yes' | 'review' | 'no'; interested: boolean; resume?: { slug: string; title: string } | null } | null, source: string) => {
    if (!result) return;
    await recordLeadEvaluation({
      id: state.id,
      lead: state.lead,
      source,
      slots: state.slots,
      decision: result.decision,
      interested: result.interested,
      matchedResumeSlug: result.resume?.slug,
      matchedResumeTitle: result.resume?.title,
    });
  };

  if (!chatEnabled()) {
    return finish('The recruiter fit-check is temporarily paused. Use the contact form on this site (/#contact) and Souparno will reply directly.');
  }

  if (state.completed && file) {
    // A new JD upload after a completed check starts a fresh conversation.
    state = newChatState(ipHash);
  }

  if (messageLimitReached(state)) {
    return finish('This chat has reached its message limit. Use the contact form on this site (/#contact) and Souparno will take it from here, or start over with a shorter JD.');
  }

  // Phase 0: capture the recruiter's name and firm before processing any JD or role details.
  if (!state.completed && !leadComplete(state)) {
    if (file) {
      state.turns += 1;
      state.updatedAt = Date.now();
      return finish(
        state.lead.name
          ? 'Before I can process the JD, which recruiting firm or company are you with?'
          : 'Before I can process the JD, what’s your name?'
      );
    }
    if (!message) return finish(GREETING);
    state.turns += 1;
    state.updatedAt = Date.now();
    const screened = screenMessage(message, state);
    if (screened.kind === 'greeting') return finish(GREETING);
    const faqAnswer = screened.kind === 'faq' ? screened.answer || '' : '';

    if (!state.lead.name) {
      const name = cleanLeadName(message);
      if (!name || name.length < 2 || message.length > 120 || /\?\s*$/.test(message) || looksLikeJobDescription(message)) {
        return finish(faqAnswer ? `${faqAnswer}\n\nBefore we continue — what’s your name?` : 'Before I can run the fit check, what’s your name?');
      }
      state.lead.name = name;
      return finish(`Thanks, ${name}. Which recruiting firm or company are you with?`);
    }

    const firm = cleanLeadFirm(message);
    if (!firm || firm.length < 2 || message.length > 140 || /\?\s*$/.test(message) || looksLikeJobDescription(message)) {
      return finish(faqAnswer ? `${faqAnswer}\n\nWhich recruiting firm or company are you with?` : 'Which recruiting firm or company are you with?');
    }
    state.lead.firm = firm;
    return finish(`Thanks, ${state.lead.name} from ${firm}. Upload or paste a JD, or tell me about the role.`);
  }

  const bookingIntent = /\b(book|schedule|meeting|intro\s+call|call|availability|available|times?|slots?)\b/i.test(message);

  const offerBookingOptions = async (prefix: string) => {
    const options = await getBookingOptions();
    if (options.slots.length) {
      return finish(prefix, { bookingOptions: { slots: options.slots, fallbackUrl: options.fallbackUrl } });
    }
    if (options.fallbackUrl) {
      return finish('Pick a time directly on Calendly below:', {
        bookingOptions: { slots: [], fallbackUrl: options.fallbackUrl },
      });
    }
    return finish('Booking isn’t available right now — use the contact form on this site (/#contact) and Souparno will arrange a time.');
  };

  // Phase 2: in-chat booking once a fit check is complete and interested.
  if (state.completed && (bookingAction === 'select_slot' || state.booking.stage === 'name' || state.booking.stage === 'email')) {
    if (!(await stateIsInterested(state.slots))) {
      state.booking = emptyBooking();
      return finish('This fit check didn’t come back as a match, so there’s no intro call to book. Press Start over if the role changes.');
    }

    if (bookingAction === 'select_slot') {
      state.turns += 1;
      state.updatedAt = Date.now();
      const target = Date.parse(slotInput);
      if (!Number.isFinite(target)) {
        return offerBookingOptions('Pick one of the available times below (shown in your local time):');
      }
      if (!(await isSlotAvailable(slotInput))) {
        return offerBookingOptions('That time just filled up — pick another below:');
      }
      const knownName = state.lead.name || '';
      state.booking = { ...emptyBooking(), stage: knownName ? 'email' : 'name', slot: new Date(target).toISOString(), name: knownName, timezone };
      return finish(
        knownName
          ? `Great — I’ll book that 30-min intro call for ${knownName}. What email should Calendly send the invite to?`
          : 'Great — I’ll book that 30-min intro call. What name should I use for the invite?'
      );
    }

    if (state.booking.stage === 'name') {
      state.turns += 1;
      state.updatedAt = Date.now();
      const name = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 100);
      if (name.length < 2) return finish('What name should I put on the invite?');
      state.booking.name = name;
      state.booking.timezone = timezone;
      state.booking.stage = 'email';
      return finish(`Thanks, ${name}. What email should Calendly send the invite to?`);
    }

    if (state.booking.stage === 'email') {
      state.turns += 1;
      state.updatedAt = Date.now();
      const email = String(message || '').trim().toLowerCase();
      if (!isRecruiterEmail(email)) return finish('That email doesn’t look right — what email should Calendly use?');
      const { slot, name } = state.booking;
      try {
        const confirmation = await bookMeeting({ slot, name, email, timezone });
        await recordBookingAttempt({ sessionId: state.id, status: 'booked', startTime: confirmation.startTime, email });
        state.booking = {
          ...emptyBooking(),
          stage: 'booked',
          slot,
          timezone,
          cancelUrl: confirmation.cancelUrl || '',
          rescheduleUrl: confirmation.rescheduleUrl || '',
        };
        return finish(
          'Booked — Calendly is sending the confirmation email with the calendar invite, reschedule link and cancel link.',
          { bookingConfirmation: confirmation }
        );
      } catch (error) {
        const status = error instanceof CalendlyError ? error.status : 502;
        console.error('[recruiter] Calendly booking failed:', error instanceof Error ? error.message : 'unknown');
        await recordBookingAttempt({ sessionId: state.id, status: 'failed', email });
        state.booking = emptyBooking();
        if (status === 409) return offerBookingOptions('That time just filled up — pick another below:');
        const options = await getBookingOptions();
        return finish(
          'I couldn’t complete the booking automatically. You can pick a time directly on Calendly below, or use the contact form on this site (/#contact).',
          { bookingOptions: { slots: status === 400 ? options.slots : [], fallbackUrl: options.fallbackUrl } }
        );
      }
    }
  }

  // Completed conversations only answer booking requests, recruiter FAQs / resets; new checks use Start over.
  if (state.completed && !file) {
    state.turns += 1;
    state.updatedAt = Date.now();
    if (!message) return finish('This fit check is complete. Press Start over to check another role.');
    if (bookingIntent) {
      if (!(await stateIsInterested(state.slots))) {
        return finish('This fit check didn’t come back as a match, so there’s no intro call to book. Press Start over if the role changes.');
      }
      if (state.booking.stage === 'booked') {
        return finish('Your intro call is already booked — use the reschedule or cancel link from the Calendly confirmation email if you need to change it.');
      }
      return offerBookingOptions('Here are the next available 30-min intro call times (shown in your local time):');
    }
    const screened = screenMessage(message, state);
    if (screened.kind === 'faq' || screened.kind === 'greeting') return finish(screened.answer || GREETING);
    return finish('This fit check is complete. Press Start over to check another role, or use the contact form on this site (/#contact).');
  }

  state.turns += 1;
  state.updatedAt = Date.now();

  // JD extraction path (uploaded file or pasted JD-like text).
  const runJdExtraction = async (jdText: string, sourceLabel: string) => {
    if (!looksLikeJobDescription(jdText)) {
      return finish('That doesn’t look like a job description. Paste the JD or tell me the role title, type, arrangement, pay and mandatory experience.');
    }

    const quota = await consumeLlmQuota({ ipHash, sessionLlmCalls: state.llmCalls });
    if (!quota.allowed) {
      return finish(quota.message || 'The AI fit-check limit has been reached. Use the contact form on this site (/#contact) and Souparno will take a look.');
    }
    state.llmCalls += 1;

    let extractionError: string | null = null;
    try {
      const result = await extractJdWithLlm(jdText, state.id);
      await recordLlmCost(result.costUsd);
      mergeExtracted(state, result.fields);
    } catch (error) {
      if (error instanceof JdError) {
        extractionError = error.message;
      } else {
        extractionError = 'I could not fully parse that job description.';
        console.error('[recruiter] unexpected JD extraction error:', error instanceof Error ? error.message : 'unknown');
      }
      mergeExtracted(state, heuristicExtract(jdText));
    }

    const summary = summariseSlots(state.slots);
    const earlyResult = await earlyRejectionResult(state.slots);
    if (earlyResult) {
      state.completed = true;
      await auditLead(earlyResult, sourceLabel);
      return finish('Thanks — I can already tell this one isn’t the right fit, so there’s no need to collect the rest. I’d rather be upfront than waste your time.', { result: earlyResult });
    }
    if (isComplete(state.slots, state.experienceAnswered)) {
      const profile = toProfile(state.slots);
      if (!profile) return finish('I have the details but could not complete the fit check.');
      const result = await buildChatResult(profile, state.id);
      state.completed = true;
      await auditLead(result, sourceLabel);
      const replyText = result.decision === 'no'
        ? 'Thanks for sharing the details — I don’t think this one is the right fit for me right now, but I appreciate you thinking of me.'
        : extractionError
          ? `I couldn’t fully parse the ${sourceLabel}, so I used what I could extract — here’s the fit check.`
          : 'Thanks — I’ve got what I need. Here’s the fit check.';
      return finish(replyText, { result });
    }

    const missing = missingSlots(state.slots, state.experienceAnswered);
    const lead = extractionError
      ? `${extractionError} I’ve kept what I could read from the ${sourceLabel}.`
      : summary
        ? `From the ${sourceLabel} I extracted: ${summary}.`
        : `I couldn’t pull structured details from that ${sourceLabel}.`;
    return finish(`${lead}\n\n${nextQuestion(missing, state.slots)}`);
  };

  if (file) {
    let jdText: string;
    try {
      jdText = await extractDocumentText(file);
    } catch (error) {
      if (error instanceof JdError) return finish(error.message);
      console.error('[recruiter] file extraction error:', error instanceof Error ? error.message : 'unknown');
      return finish('I could not read that file. Paste the JD text or add the role details directly.');
    }
    return runJdExtraction(jdText, 'uploaded JD');
  }

  if (!message) {
    return finish(nextQuestion(missingSlots(state.slots, state.experienceAnswered), state.slots));
  }

  const screened = screenMessage(message, state);
  if (screened.kind === 'faq' || screened.kind === 'greeting' || screened.kind === 'thanks') {
    return finish(screened.answer || GREETING);
  }
  if (screened.kind === 'blocked') {
    state.denied += 1;
    const suffix =
      state.denied >= 3
        ? '\n\nLet’s keep this to the recruiter fit check — upload a JD or share the role details.'
        : '';
    return finish(`${BLOCKED_REPLY}${suffix}`);
  }
  if (screened.kind === 'jd') {
    // Pasted JD text — truncate before extraction; parser enforces its own hard cap.
    return runJdExtraction(message.slice(0, 60_000), 'pasted JD');
  }

  // Local conversational slot filling — no LLM tokens used.
  const merged = mergeLocalText(state, message);
  const earlyLocal = await earlyRejectionResult(state.slots);
  if (earlyLocal) {
    state.completed = true;
    await auditLead(earlyLocal, 'typed chat');
    return finish('Thanks — I can already tell this one isn’t the right fit, so there’s no need to collect the rest. I’d rather be upfront than waste your time.', { result: earlyLocal });
  }
  if (isComplete(state.slots, state.experienceAnswered)) {
    const profile = toProfile(state.slots);
    if (!profile) return finish('I have the details but could not complete the fit check.');
    const result = await buildChatResult(profile, state.id);
    state.completed = true;
    await auditLead(result, 'typed chat');
    return finish(
      result.decision === 'no'
        ? 'Thanks for sharing the details — I don’t think this one is the right fit for me right now, but I appreciate you thinking of me.'
        : 'Thanks — I’ve got what I need. Here’s the fit check.',
      { result }
    );
  }

  const missing = missingSlots(state.slots, state.experienceAnswered);
  if (!merged.changed) {
    return finish(`I didn’t catch that. ${nextQuestion(missing, state.slots)}`);
  }
  const summary = summariseSlots(state.slots);
  const prefix = summary ? `Got it: ${summary}.\n\n` : '';
  return finish(`${prefix}${nextQuestion(missing, state.slots)}`);
};

function publicState(state: ChatState) {
  return {
    completed: state.completed,
    missing: state.completed ? 0 : missingSlots(state.slots, state.experienceAnswered).length,
    turns: state.turns,
    llmCalls: state.llmCalls,
  };
}

export const GET: APIRoute = () =>
  new Response(JSON.stringify({ ok: false, error: 'Method not allowed.' }), {
    status: 405,
    headers: { 'Content-Type': 'application/json; charset=utf-8', Allow: 'POST' },
  });
