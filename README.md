# Personal site, writing studio & recruiter AI fit check

Open-source demo live at [souparno.com](https://souparno.com) — built for Souparno Bandyopadhyay and structured as a reusable template. Fork it, replace the site content and environment values, and deploy to your own Vercel account.

- **Framework:** Astro 6 (`output: 'server'`) + `@astrojs/vercel` adapter — lightweight, content-first, zero client framework JS.
- **Hosting:** Vercel Hobby (free), a personal Vercel team / project.
- **Blog storage:** Vercel Blob, **private** store (demo name `souparno-blog`). Drafts are only readable server-side; public pages filter to `published: true`.
- **Admin auth:** GitHub OAuth 2.0 (Authorization Code flow), single-owner allowlist, HMAC-signed HTTP-only session cookie. No database of users or passwords.
- **Contact form:** Vercel serverless API route with honeypot, fill-time trap, same-origin check, per-IP rate limiting and env-based mail provider (SMTP / Resend / SendGrid).

> Contact is only through the site's contact form. No email address or phone number is exposed in public HTML, metadata, JSON-LD, client bundles, docs or the downloadable PDF. Personal files, raw CVs, keys and private notes belong in ignored `private/` or `.env.local` — never commit them.

## URLs

| Route | What it is |
| --- | --- |
| `/` | Home: hero, collapsible experience cards, collapsible skills, latest writing, credentials, contact |
| `/leadership/` | Three-lens leadership approach: programme/delivery, release/platform/DevOps, quality/test architecture + AI-enabled engineering (collapsible pillar cards) |
| `/projects/` | Selected work: six collapsible project cards |
| `/blog/` | Public list of published notes and links |
| `/blog/[slug]/` | Published post / link note (Markdown rendered to HTML) |
| `/rss.xml` | RSS feed of published posts |
| `/admin/` | Private writing dashboard — blog posts (GitHub OAuth allowlist only) |
| `/admin/settings/` | Private chatbot settings: fit-check rules, résumé library and audit log |
| `/recruiter/` | Public conversational recruiter fit check (JD upload/paste or typed role) |
| `/api/recruiter/chat` | Gated chat endpoint: local filter → quotas → optional OpenCode Go JD extraction → deterministic fit → Calendly slots + in-chat booking |
| `/api/recruiter/policy` | Admin fit-check rules read/update (session-protected) |
| `/api/recruiter/audit` | Admin recruiter audit log read (session-protected) |
| `/api/recruiter/resume` | Signed, expiring resume download from the private library |
| `/api/contact` | Contact form POST endpoint |
| `/api/auth/login` → `/api/auth/callback` | GitHub OAuth 2.0 flow |
| `/api/auth/logout`, `/api/auth/me` | Session management |
| `/api/posts`, `/api/posts/[slug]` | Post CRUD (session-protected for writes) |
| `/api/resumes`, `/api/resumes/[slug]` | Admin resume library: upload tagged PDFs, list/open/delete (session-protected) |

## Project layout

```text
src/
  lib/
    auth.ts              OAuth state, HMAC session cookie, same-origin helper
    posts.ts             Post schema, validation, Vercel Blob CRUD, draft filtering
    markdown.ts          marked rendering, excerpts, date formatting
    jd.ts                PDF (unpdf) / DOCX (mammoth) text extraction + OpenCode Go extraction
    calendly.ts          Calendly availability + in-chat booking (POST /invitees)
    recruiter.ts         Deterministic pay policy, fit evaluation, résumé tag/title matching
    recruiter-chat.ts    Local intent gate, FAQ, slot state machine, signed chat cookie, public outcomes
    recruiter-quota.ts   LLM call/dollar quotas in private Blob (session, IP hash, daily/monthly)
    recruiter-policy.ts  Live fit rules in private Blob (recruiter-config/policy.json)
    resumes.ts           Private résumé library CRUD + signed download tokens
  components/            Header.astro, Footer.astro
  layouts/               Base.astro (head, theme, metadata, JSON-LD, shared scripts)
  pages/
    index.astro          Home page (hero, experience, skills, writing, credentials, contact)
    leadership.astro     Three-lens leadership approach + AI band (collapsible pillar cards)
    projects.astro       Selected work (collapsible project cards)
    blog/                Blog list + post detail (SSR)
    how-its-built.astro  Case study page
    recruiter.astro      Conversational recruiter fit check shell
    admin/index.astro    Login + writing studio (blog admin)
    admin/settings.astro Chatbot settings: fit rules + resume library + audit log
    api/                 Contact, auth, posts, recruiter (chat/policy/resume), resumes
    rss.xml.ts           RSS feed
public/
  styles.css             All site styling, light/dark tokens, blog/admin/recruiter styles
  main.js                Theme toggle, mobile nav, reveal animations, contact form
  admin.js               Writing dashboard interactions
  admin-resumes.js       Resume library upload/open/delete UI
  admin-audit.js         Recruiter audit log UI (search/decision filters)
  admin-policy.js        Fit-check rules editor UI
  recruiter.js           Recruiter chat UI: messages, JD upload, slot picker, booking card
  favicon.svg, og-image.svg, og-image.png
```

## Agentic development

```bash
cd ~/Code/souparno-com
npm install
npm run dev        # loads .env.local automatically; http://localhost:4321
npm run build      # production build; catches Astro/Vite errors
npm run check      # optional Astro/TS diagnostics
vercel --prod --yes  # deploy current working tree to production
```

Local dev needs `.env.local` (gitignored). It is populated by `vercel env pull --environment development --yes` and should contain `BLOB_READ_WRITE_TOKEN`, `AUTH_SECRET`, `ADMIN_GITHUB_LOGIN`, `SITE_URL=http://localhost:4321` and (once configured) GitHub OAuth / contact mail variables. Optional recruiter extras: `OPENCODE_API_KEY` (JD extraction), `CALENDLY_ACCESS_TOKEN` (live slots/booking), `RECRUITER_BOOKING_URL` fallback. For local admin login, the GitHub OAuth App callback can be temporarily changed to `http://localhost:4321/api/auth/callback` or set `SITE_URL` to the production URL for the auth redirect.

Do not edit generated files in `dist/` or `.vercel/`. Content edits belong in `src/` or `public/`.

## Production environment variables

| Variable | Required for | Notes |
| --- | --- | --- |
| `SITE_URL` | Auth redirects / canonicals | `https://your-domain.com` |
| `AUTH_SECRET` | Session cookies | Long random string (`openssl rand -base64 32`); rotating it logs everyone out |
| `ADMIN_GITHUB_LOGIN` | Admin allowlist | Comma-separated GitHub logins allowed to sign in |
| `GITHUB_CLIENT_ID` | OAuth 2.0 | From the GitHub OAuth App |
| `GITHUB_CLIENT_SECRET` | OAuth 2.0 | From the GitHub OAuth App (sensitive) |
| `BLOB_READ_WRITE_TOKEN` | Blog storage | Added by `vercel storage connect`; store is private |
| `CONTACT_TO_EMAIL` | Contact form | Recipient inbox |
| `CONTACT_FROM_EMAIL` | Contact form | Verified sender |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Contact form (SMTP option) | iCloud Mail: `smtp.mail.me.com`, `587`, app-specific password |
| `RESEND_API_KEY` | Contact form (Resend option) | Alternative to SMTP |
| `SENDGRID_API_KEY` | Contact form (SendGrid option) | Alternative to SMTP / Resend |

### Recruiter + Calendly environment variables

| Variable | Required for | Notes |
| --- | --- | --- |
| `OPENCODE_API_KEY` | JD extraction | OpenCode Go key, **Models only** permission (server-side) |
| `RECRUITER_LLM_MODEL` | JD extraction | Default `deepseek-v4.1-flash` |
| `OPENCODE_BASE_URL` | JD extraction | Default `https://opencode.ai/inference/go/openai/v1` |
| `RECRUITER_CHAT_ENABLED` | Kill switch | `false` disables AI fit-check calls |
| `RECRUITER_BASE_ANNUAL_PAY` | Fit policy fallback | Default CAD `150000`; live value is edited in `/admin/` → Fit-check rules |
| `RECRUITER_SESSION_LLM_LIMIT` | Quota | Default `3` LLM calls per chat |
| `RECRUITER_SESSION_MESSAGE_LIMIT` | Quota | Default `12` messages per chat |
| `RECRUITER_IP_DAILY_LLM_LIMIT` | Quota | Default `20` LLM calls per IP hash/day |
| `RECRUITER_DAILY_LLM_LIMIT` | Quota | Default `40` LLM calls globally/day |
| `RECRUITER_DAILY_BUDGET_USD` | Quota | Default `0.10` equivalent USD/day |
| `RECRUITER_MONTHLY_BUDGET_USD` | Quota | Default `2.00` equivalent USD/month |
| `RECRUITER_BOOKING_URL` | Fallback scheduling | Public Calendly/Cal.com 30-min link |
| `CALENDLY_ACCESS_TOKEN` | Live slots + booking | Server-only personal access token with `users:read`, `event_types:read`, `availability:read`, `scheduled_events:write` |

### GitHub OAuth App setup

1. GitHub → Settings → Developer settings → OAuth Apps → **New OAuth App**.
2. Homepage URL: `https://your-domain.com`.
3. Authorization callback URL: `https://your-domain.com/api/auth/callback`.
4. Register, copy **Client ID**, generate a **Client secret**.
5. Add both to Vercel (`GITHUB_CLIENT_ID` as config, `GITHUB_CLIENT_SECRET` as sensitive) and redeploy.
6. Visit `https://your-domain.com/admin/` → **Sign in with GitHub** as your allowlisted GitHub account.

Only logins listed in `ADMIN_GITHUB_LOGIN` are accepted; anyone else gets `/admin/?error=unauthorized`.

## Adding / editing posts

Sign in at `/admin/`, then use the writing studio:

- **Note / article:** Markdown content, optional tags and excerpt.
- **Link + commentary:** URL required; content is optional commentary. Appears as a Link card and on `/blog/` with an external link CTA.
- **Publish publicly:** unchecked posts are drafts — they stay in the private Blob store and are excluded from public list, home, post pages and RSS.
- **Slug:** set on create (auto-derived from the title if blank); immutable afterwards so links don't break.

Posts are stored as `posts/<slug>.json` in the private Vercel Blob store. Deleting a post deletes the blob.

## DNS (GoDaddy)

GoDaddy remains the DNS provider so iCloud Mail stays intact (do not switch nameservers without migrating MX/TXT records). Set the apex `A` records and the project-specific `www` CNAME shown by `vercel domains verify your-domain.com --project your-project`.

## Security notes

- Session cookie: `HttpOnly`, `SameSite=Lax`, `Secure`, signed HMAC-SHA256, 7-day expiry; `AUTH_SECRET` never reaches the client.
- OAuth `state` is a random one-time value stored in an HttpOnly cookie and checked on callback.
- Post mutations require a valid session and same-origin `Origin` header; drafts never appear in public APIs/pages/RSS.
- Markdown is authored only by the authenticated owner; links in link posts are restricted to `http`/`https`.
- Contact form never exposes recipient/mail credentials client-side.
- CSP, `nosniff`, frame denial, referrer policy and permissions policy are set in `vercel.json`.
- Recruiter chat: signed HttpOnly state cookie; public results hide thresholds/gaps; uploaded JDs parsed in memory and never stored; résumé downloads are signed 24-hour links from private Blob. Audit records at `recruiter-audit/leads/` are private and admin-only.
- Calendly + OpenCode tokens are server-side only; booking is allowed only after a completed positive fit check, and chosen slots are re-validated before `POST /invitees`.

## Deploying

```bash
vercel --prod --yes
```

The demo does **not** expose a public static résumé download; recruiters only receive a signed, expiring résumé download after a positive fit check from the private résumé library.

The source lives in a public GitHub repo: `https://github.com/souparno29/souparno-com` (MIT licensed). Pushes to `main` can auto-deploy once (1) the Vercel account has a GitHub Login Connection (Vercel dashboard → Account Settings → Login Connections → GitHub) and (2) `vercel git connect` succeeds in this folder. Until then, deploy with `vercel --prod --yes`. Production env vars live in Vercel; never commit secrets.

## Reuse checklist

1. Replace site copy/roles in `src/pages/index.astro`, `src/pages/how-its-built.astro`, `public/og-image.svg` + `og-image.png`.
2. Replace the demo domain/contact email/social metadata in `src/layouts/Base.astro`, `src/pages/index.astro`, `src/components/Footer.astro`, `src/pages/rss.xml.ts`, and `src/lib/recruiter-chat.ts`.
3. Copy `.env.example` to `.env.local`, fill in your own OAuth app, Blob store, OpenCode key (optional), Calendly token/scopes (optional) and contact mail vars.
4. Upload your own public-safe PDFs/tags in `/admin/` → Resume library; replace seeded demo entries.
5. Keep raw CVs/private notes in gitignored `private/`; never commit `.env*` or API keys.
6. Review the licence and replace personal content before publishing your own fork.


## Recruiter AI fit check

`/recruiter/` is a conversational fit-check chatbot for recruiters. It replaces a form with a chat that collects: role title, role type (Full-time / Contract / Temporary-FT), work arrangement (Remote / Hybrid / On-site), **location for hybrid/on-site roles**, annual or hourly CAD pay, optional employer, mandatory tech stack, industry domain, mandatory tools and mandatory certifications. The bot starts every new chat by collecting the recruiter's name and recruiting firm.

**Flow**
1. On every new chat, the bot first asks for the recruiter’s **name** and **recruiting firm/company** (captured in the signed chat state and available for the audit log / booking).
2. Recruiter uploads a **PDF or DOCX JD** (max 4 MB), pastes JD text, or types the details.
3. Local gate screens every message first. Unrelated chat, jokes, code requests, prompt injection and other non-recruiting input get a canned refusal with **zero LLM calls**.
4. Recruiter FAQs (roles, locations, contract/temp, pay, résumé, intro call, contact) are answered from static templates with **zero LLM calls**.
5. Simple slot answers and typed details are parsed locally with **zero LLM calls**.
6. Only uploaded/pasted/long JD text triggers one OpenCode Go extraction call (strict JSON, max 500 output tokens, 12,000 input chars) to fill the slots.
7. The deterministic engine evaluates the offer, location/relocation rules and matches a tagged résumé; the bot asks for missing details one question at a time until the result is ready.

**Pay policy** (`src/lib/recruiter.ts`; current base from `RECRUITER_BASE_ANNUAL_PAY`, default CAD 150,000/yr; hourly annualised at 2,080 h)

| Role type | Remote | Hybrid | On-site |
|---|---:|---:|---:|
| Full-time | base × 1.10 | base × 1.20 | base × 1.25 |
| Contract | base × 1.20 | base × 1.35 | base × 1.45 |
| Temporary-FT | always “I’ll take a look” (lowest preference; never auto-rejected) | same | same |

Public results expose only three things: a **yes** (matched résumé + optional 30-min intro-call booking), or a **polite decline**. Internal review/pay math, thresholds, gaps, preferences, match scores and reasons are never returned. Registered chatbot FAQs do not answer questions about salary expectations, location, role preferences, strengths/weaknesses, adjacency or personal opinions — they redirect to running the fit check. Only process questions (upload/JD, résumé download, intro-call booking, contact form) get a short answer. `RECRUITER_BOOKING_URL` is the public 30-min booking link fallback. Optional `CALENDLY_ACCESS_TOKEN`: when present, positive results fetch real 30-minute slots from the Calendly API (`event_type_available_times`) and the chatbot books the chosen slot through `POST /invitees`, then shows the confirmation plus cancel/reschedule links. If the token is missing/lacks scope or no slots are returned, the result falls back to the public booking link (or contact-form link if no booking link is set).

### Skill & title adjacency (no exact-keyword rejection)

`src/lib/adjacency.ts` encodes the adjacent tools, platforms and role titles evidenced across the résumé knowledge base (cloud, IaC, containers, CI/CD, observability, messaging, testing/performance, APIs, data, AI, embedded release, plus TPM/Delivery, DevOps/Release/Platform and QA/Test title families).

- **JD-extraction prompt:** includes the adjacency context so equivalent/adjacent terminology is recognised; it must still extract the JD's own requirements and must never reject or omit a role because the candidate has an adjacent stack.
- **Résumé matching:** expands the role/JD query across adjacent groups — e.g. a JD asking for **AWS** also scores evidence in **GCP/GKE/OpenShift/Kubernetes/Terraform**, Jenkins vs GitHub Actions, Selenium vs Playwright, QA Architect vs Test Lead, etc.
- **Acceptance decision:** tech stack never rejects a role. `evaluateFit` still decides only on role type, work arrangement and pay.
- **Recruiter FAQ:** “Would he be open to AWS if he has GCP?” is answered from the same adjacency map — without inventing tools not evidenced in the résumé.

### Location & relocation rules (hybrid / on-site)

- **Remote** roles do not ask for location or relocation.
- **Hybrid / on-site** roles ask for the **role location**. Vancouver / Metro Vancouver / Lower Mainland municipalities are local (Vancouver, Burnaby, Richmond, Surrey, Coquitlam, Port Coquitlam, Port Moody, New Westminster, North/West Vancouver, Delta, Langley, Maple Ridge, Pitt Meadows, White Rock, Bowen Island).
- Outside that area → the bot asks **whether relocation support is provided**:
  - **No / not provided** → immediate polite decline, no pay/experience questions.
  - **Yes** → the offer must clear the relocation pay floor: **max(role type/work mode multiplier, 1.30× base)** — i.e. at least a **30% salary bump** over current base, including for Temporary-FT roles. Local roles keep their normal multipliers.
- A JD with an explicit location/relocation answer fills these slots automatically; otherwise the chat asks. These rules are internal — public results still only show a yes (matched résumé + intro-call option) or a polite decline, with no thresholds or reasons.

### Fit-check rules editor

`/admin/settings/` → **Fit-check rules** edits the live policy without a redeploy:
- Base annual pay (CAD)
- Full-time / Contract / Temporary-FT multipliers for Remote / Hybrid / On-site
- **Accept any job** override — every role returns Interested regardless of threshold (e.g. layoff window)
- **Always review Temporary-FT** toggle

Stored privately at `recruiter-config/policy.json`; `RECRUITER_BASE_ANNUAL_PAY` is the default/fallback only. Changes apply to the next chat evaluation immediately.

**Audit log** (`/admin/settings/` → Audit log at the bottom)
- Every completed fit check writes a private record at `recruiter-audit/leads/<session-id>.json` (no raw JD text).
- Captures recruiter **name + firm collected at chat start**, employer, role/title/type/arrangement, mandatory fields, decision (`yes` / `review` / `no`), matched résumé, résumé download time/title, and booking status/time (plus recruiter email if booking).
- Opening a signed résumé link logs `resumeDownloadedAt` + downloaded résumé. Booking success/failure logs `bookingStatus`.
- Admin UI has search, decision filter, refresh; private API `/api/recruiter/audit` requires the admin session.

**Resume library** (`/admin/settings/` → Resume library)
- Upload tagged PDFs (private Vercel Blob, `resumes/<slug>.pdf`; metadata in `resume-library/index.json`). There is no public static PDF download on the site — résumés are only served through signed download links after a positive fit check.
- Matching score = tag phrases in the role/JD query + résumé title tokens matching the role title; fallback is the private `general` résumé (`resumes/general.pdf`).
- Recruiter downloads use HMAC-signed, 24-hour links (`/api/recruiter/resume?...`) and stream from private storage — the files are not publicly listable.
- Seeded examples: `programme-delivery`, `release-platform-devops`, `quality-test-architecture`; replace or add your own in `/admin`.

### In-chat booking with Calendly

- With `CALENDLY_ACCESS_TOKEN` set, positive results include **real available 30-minute slots** (`GET /event_type_available_times`) and the recruiter can pick one directly in chat.
- The bot uses the recruiter’s name from the start of the chat and asks for **email**, re-validates slot availability, then books via `POST /invitees` and returns confirmation with **Reschedule / Cancel** links. Times are shown in the recruiter's local timezone.
- The token needs: `users:read`, `event_types:read`, `availability:read`, `scheduled_events:write` (new Calendly tokens have no API access until scopes are selected).
- If the token is missing/lacks scope or no slots exist, the chat falls back to **`RECRUITER_BOOKING_URL`** (public 30-min link) or the contact form.
- Test booking path: positive result → slot buttons → `booking_action=select_slot` → name → email → confirmation card.
- **Declines never show résumé, booking slots or pay thresholds**, even if Calendly is configured.

**OpenCode Go extraction**
- Endpoint default: `https://opencode.ai/inference/go/openai/v1/chat/completions`, model `RECRUITER_LLM_MODEL` (default `deepseek-v4.1-flash`), auth `OPENCODE_API_KEY`.
- Key should be **Models only**; the site is the only caller and never exposes it.
- Requests send `User-Agent: souparno-com-recruiter/1.0` and `x-opencode-session` set to the chat session id.
- If the key/API is missing or fails, the user gets a friendly message and heuristic slots; the chat still works for manual detail entry.

**Token-abuse guardrails**
- Local keyword/FAQ/slot gate before any model call
- Per-session LLM calls (3), per-session messages (12), per-IP-hash LLM calls/day (20), global LLM calls/day (40)
- Daily equivalent budget USD 0.10, monthly USD 2.00 tracked from OpenCode `usage` (`opencode.allowance` / list cost) in private Blob counters
- Kill switch `RECRUITER_CHAT_ENABLED=false`
- Uploads processed in memory only; no JDs stored; IPs stored only as HMAC hashes
- Quotas are server-side and checked before each call; usage counters live at `recruiter-usage/global/...` and `recruiter-usage/ip/<hash>/...` in private Blob

> OpenCode Go subscription: Go plan includes $100/month equivalent usage for `deepseek-v4.1-flash` (5-hour limit 20%, weekly 50%). Console budgets do not count Go-plan usage, so the app-side `$2/month` budget is the tighter hard cap. Keep “Use balance” off if you don't want credit overage. Typical 5 recruiters/day is well under $1/month equivalent.
