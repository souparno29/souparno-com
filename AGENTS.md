# Agent notes — personal site, writing studio & recruiter fit check

Quick context for coding agents working in this repo.

## Stack

- Astro 6 SSR (`output: 'server'`), `@astrojs/vercel` adapter, TypeScript frontmatter in `.astro`/API routes.
- No React/Vue/Svelte runtime. Public JS is vanilla (`public/main.js`, `public/admin.js`). Global CSS is `public/styles.css`.
- Blog data: private Vercel Blob store (demo name `souparno-blog`), one JSON blob per post at `posts/<slug>.json`. Server-only access via `@vercel/blob`.
- Auth: GitHub OAuth 2.0 authorization-code flow + HMAC-signed session cookie. See `src/lib/auth.ts`; allowlist env `ADMIN_GITHUB_LOGIN`.
- Contact mail: `src/pages/api/contact.ts` supports iCloud SMTP (nodemailer), Resend or SendGrid via env.
- Recruiter AI fit check: `src/pages/recruiter.astro`, `public/recruiter.js`, `src/pages/api/recruiter/chat.ts`, `src/lib/recruiter-chat.ts`, `src/lib/jd.ts`, `src/lib/recruiter-quota.ts`, `src/lib/recruiter.ts`, `src/lib/resumes.ts`, `src/lib/calendly.ts`, `src/lib/recruiter-policy.ts`; uploads parsed in memory via `unpdf` (PDF) + `mammoth` (DOCX); OpenCode Go is called only after local gate + quota check. Recruiter UI: `public/recruiter.js`, `public/admin-resumes.js`, `public/admin-policy.js`.
- Deployment: Vercel Hobby (free). CLI deploy: `vercel --prod --yes`. Public GitHub repo: `https://github.com/souparno29/souparno-com` (MIT); `vercel git connect` requires a Vercel GitHub login connection.

## Commands

```bash
npm install
npm run dev      # loads .env.local via node --env-file-if-exists; port 4321
npm run build    # must pass before deploying
vercel --prod --yes
```

`.env.local` is gitignored and populated from Vercel (`vercel env pull --environment development --yes`). Local dev needs `SITE_URL=http://localhost:4321`, `AUTH_SECRET`, `ADMIN_GITHUB_LOGIN`, `BLOB_READ_WRITE_TOKEN`, and OAuth/mail vars when testing those flows. Recruiter extras: `OPENCODE_API_KEY` + `RECRUITER_LLM_MODEL` (JD extraction), `CALENDLY_ACCESS_TOKEN` (needs `users:read`, `event_types:read`, `availability:read`, `scheduled_events:write`) and `RECRUITER_BOOKING_URL` fallback.

## Where to change things

- Home page: `src/pages/index.astro` (hero, experience, skills, writing, credentials, contact).
- Leadership page: `src/pages/leadership.astro`; Projects page: `src/pages/projects.astro`. All major cards use native `<details>/<summary>` collapsible cards (experience, skills, pillars, projects, education).
- Nav labels: Leadership → `/leadership/`, Projects → `/projects/`; home links still hash for Experience/Skills/Contact.
- Blog list/detail: `src/pages/blog/index.astro`, `src/pages/blog/[slug].astro`.
- Admin pages: `src/pages/admin/index.astro` (blog/writing studio, `/admin/`) and `src/pages/admin/settings.astro` (fit rules + resume library + audit log, `/admin/settings/`); tabs in `src/components/AdminNav.astro`; scripts `public/admin.js`, `public/admin-resumes.js`, `public/admin-policy.js`, `public/admin-audit.js`; logout binding lives at the top of `admin.js` so it works on both pages.
- Post validation/CRUD/draft rules: `src/lib/posts.ts`.
- Auth/cookies/OAuth: `src/lib/auth.ts`, `src/pages/api/auth/*`.
- Contact form backend: `src/pages/api/contact.ts`; front-end submit: `public/main.js`.
- Recruiter resume library: settings section in `src/pages/admin/settings.astro` + `public/admin-resumes.js`; APIs under `src/pages/api/resumes/`; private Blob at `resumes/<slug>.pdf` + `resume-library/index.json`; signed download tokens in `src/lib/resumes.ts` and `src/pages/api/recruiter/resume.ts`.
- Public recruiter chat must only expose: yes/interested + matched résumé download + intro-call options, or a polite decline. Never return or answer salary expectations, pay thresholds/multipliers, match scores, internal reasons (including Temporary-FT preference/review), location, target roles, adjacency/strength/weakness details or candid opinions. `publicOutcome` maps Temporary-FT `review` to the same generic public “yes”; `reasons` is empty; match `score` is stripped. Registered FAQs only cover upload/JD, résumé download, intro-call booking, contact form and generic identity/scope; sensitive questions get the generic scope refusal. Internal adjacency (`src/lib/adjacency.ts`) and prompt context remain server-side only.
- Calendly booking: `src/lib/calendly.ts` runs server-side only; with `CALENDLY_ACCESS_TOKEN` it resolves the active 30-min event type, lists available slots (`event_type_available_times`) in positive results, and books the recruiter-selected slot with `POST /invitees` during the chat (name → email → confirmation). It falls back to `RECRUITER_BOOKING_URL` on any failure (auth errors back off for 5 min). Never expose `CALENDLY_ACCESS_TOKEN` or raw Calendly API errors to the client.
- Recruiter audit: `src/lib/audit.ts` writes private `recruiter-audit/leads/<session-id>.json` records (lead name/firm from chat start, employer/role/policy fields, decision, matched résumé, download timestamp/slug, booking status/time, optional booking email; no raw JD text). Hooks in `src/pages/api/recruiter/chat.ts` (evaluation + booking) and `src/pages/api/recruiter/resume.ts` (download); admin API `src/pages/api/recruiter/audit.ts`, UI in settings + `public/admin-audit.js`. Resume token payload includes `sid` for download attribution.
- Location / relocation rules: `Slots.location` + `Slots.relocation`; `classifyLocation()` and `RELOCATION_BUMP = 1.3` live in `src/lib/recruiter.ts`. Remote ignores location. Hybrid/on-site must collect location; local = Vancouver / Metro Vancouver / Lower Mainland cities. Non-local asks relocation; `relocation === 'no'` is a hard decline; `relocation === 'yes'` forces threshold multiplier `max(policy multiplier, 1.30)` — including Temporary-FT — before any review/yes. `missingSlots()` asks location/relocation before pay; `earlyRejectionProfile()` handles no-relocation and below-floor pay before pay/experience prompts. JD extraction fills `location`/`relocation` when stated. Public results still hide all rules/reasons.
- Recruiter fit policy: `src/lib/recruiter.ts` (`evaluateFit(profile, policy)`) + live policy in private Blob `recruiter-config/policy.json` via `src/lib/recruiter-policy.ts` and `src/pages/api/recruiter/policy.ts`; edited in `/admin/settings/` → Fit-check rules (`public/admin-policy.js`); env `RECRUITER_BASE_ANNUAL_PAY` is fallback default only. Temporary-FT always `review` by default (toggle in policy).
- Shared header/footer/head: `src/components/Header.astro`, `Footer.astro`, `src/layouts/Base.astro`.
- Styling: `public/styles.css` (theme tokens at top; blog/admin styles appended).
- Security headers/CSP + framework setting: `vercel.json`.

## Invariants

- Never expose an email address or phone number publicly (HTML, metadata, JSON-LD, client JS, docs, PDF or API responses). Contact is through the contact form only; chat fallbacks point to `/#contact`. Never commit `.env*` or secrets.
- Drafts (`published: false`) must never appear in public HTML, public API responses, or `/rss.xml`.
- Post mutation APIs (`POST/PUT/PATCH/DELETE /api/posts*`) and logout require a valid session and same-origin `Origin`; don't weaken these checks.
- OAuth callback must validate the one-time `state` cookie; sessions are HMAC-signed with `AUTH_SECRET` and `HttpOnly`/`SameSite=Lax`/`Secure` in production.
- Link posts accept only `http:`/`https:` URLs. Slugs are immutable after creation.
- Keep private personal data (raw CVs, phone/address, keys, exports, screenshots) in ignored `private/` or `.env.local` — never commit it. Demo site content (name, career summary) lives in `src/pages/` and `public/`; replace it when reusing. Résumés live only in private Blob (`resumes/` + `resume-library/index.json`), never as public static files.
- `.vercelignore` excludes markdown/README/env files from uploads; keep docs and secrets out of the deployed bundle.

## Testing checklist

1. `npm run build` succeeds.
2. `npm run dev` with env loaded; `/`, `/blog/`, `/admin/`, `/rss.xml` return expected statuses.
3. API checks: unauthenticated POST `/api/posts` → 401; invalid origin → 403; draft not visible publicly; publish then verify `/blog/<slug>/`, home preview and RSS; delete test posts afterwards.
4. Admin: sign in with GitHub → create/edit/publish/delete a draft; verify logout clears session.
5. Recruiter flow: blocked unrelated message must not call LLM or increment counters; typed flow completes to deterministic result; high pay returns `yes` + correct matched resume + valid signed PDF download; Temporary-FT returns `review`; invalid download token returns 403.
6. Policy editor: GET/PUT `/api/recruiter/policy` requires admin session; changing base/thresholds changes chat decisions immediately; accept-any override returns `yes` for any complete role; policy falls back to defaults if the Blob entry is missing.
7. Relocation: hybrid `Vancouver, BC` asks no relocation and uses normal multipliers; hybrid `Toronto, ON` asks relocation; `No` returns a polite decline without pay questions; `Yes` + pay below 1.30× base declines; `Yes` + pay at/above 1.30× base continues to requirements and yields yes; Temporary-FT non-local also requires the 1.30 floor; remote role never asks location.
8. Adjacency: a role/JD asking for AWS should still match the platform résumé via GCP/GKE/cloud evidence; `Test Lead` maps to the quality résumé; `Technical Program Manager` maps to the programme résumé; `Zookeeper` falls back to the private `general` résumé. The adjacency FAQ should answer without inventing Azure/GitLab/Ansible experience.
9. Admin split: `/admin/` shows writing studio + Blog/Chatbot settings tabs; `/admin/settings/` shows fit rules, resume library and audit log; audit API unauth returns 401; generating a fit check writes an audit record with lead name/firm, role/employer, decision; downloading the signed résumé updates downloaded fields.
8. Booking: positive result returns real slots when `CALENDLY_ACCESS_TOKEN` is scoped; choosing a slot asks name → email → creates invitee (`POST /invitees`) and shows confirmation; invalid slot is rejected; fallback link appears when token fails or no slots.
10. Deploy and verify `https://souparno.com` + `/admin/` + `/admin/settings/` on production.
