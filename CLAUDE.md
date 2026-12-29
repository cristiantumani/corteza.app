# CLAUDE.md

Guide for AI agents (and humans) working on Corteza. Read this first, then `docs/ARCHITECTURE.md`.

## What Corteza is

A team decision log focused on **Google Workspace**:

1. **Automatic capture:** reads Google Meet transcripts and Gemini meeting notes and saves the decisions in them with no human in the loop (Settings → Google Meet).
2. **Manual capture:** the Chrome extension (`browser-extension/`) and the dashboard's Log manually form.
3. **Slack as an input source,** with `/decision` and transcript uploads, **and, if a person connects it, where their meeting summaries go.** Slack must not be used for sign-up, login or identity.

**Sign-in is Google only.** A company's Google Workspace domain is its Corteza workspace.

Also kept: Jira linking, AI (semantic) search, the demo, and the weekly digest email.
Removed: the Obsidian plugin, import and export, the AI Analytics page and API keys (`/api/v1/*`) (Sept 2026). Don't re-add them; analytics will come back as roadmap C4.

## Commands

```bash
npm install
npm start                 # node src/index.js (needs .env, see .env.example)
npm test                  # unit tests; integration tests run when TEST_MONGODB_URI is set
npm run lint              # ESLint (warnings allowed, errors fail CI)
npm run typecheck         # TypeScript checks our JavaScript (JSDoc types; see tsconfig.json for the folders); errors fail CI
npm run build:css         # rebuild public/styles/tailwind.min.css after changing Tailwind classes
TEST_MONGODB_URI=mongodb://localhost:27017 npm test   # run everything against a local MongoDB
railway run node scripts/db-size.js   # space used per collection vs the Atlas free tier (512 MB); read-only
railway run node scripts/send-daily-digest.js --email you@co.com [--dry-run]   # send one person's morning summary now (last 24 h; doesn't mark the day as sent)
node scripts/eval-extraction.js   # extraction quality eval (calls Claude, costs money); run before/after prompt or model changes
railway run node scripts/eval/export-meetings.js --email you@co.com --out ~/corteza-eval   # real meetings for the eval, OUTSIDE the repo
node scripts/eval/draft-labels.js --dir ~/corteza-eval   # Claude drafts expected / not_expected labels to review (costs money)
node scripts/eval-extraction.js --dir ~/corteza-eval     # eval on reviewed real meetings (plus --with-synthetic)
node .claude/skills/corteza-design/scripts/preview.js    # screenshots of every page, desktop + mobile, fake data (no DB or sign-in)
```

CI (`.github/workflows/ci.yml`) runs lint, the type check, `npm audit --omit=dev --audit-level=high` and all tests against a MongoDB service on every PR.

## Where things live

| Area | Location |
|---|---|
| App entry, route wiring, Slack Bolt setup | `src/index.js` |
| Env config / MongoDB connection and indexes | `src/config/environment.js`, `src/config/database.js` |
| HTTP routes (handlers) | `src/routes/*.js` |
| Business logic services | `src/services/*.js` |
| Space helpers (personal space per member, default space for Slack/API) | `src/services/spaces.js` (`ensurePersonalSpace`, `ensureDefaultSpace`) |
| Spaces a user sees, with counts and roles (API and page preload) | `src/core/spaces/list-spaces.js` (`listSpacesForUser`) |
| Space/admin permission rules | `src/services/permissions.js` |
| Google sign-in routes (login page, OAuth callback; no onboarding questions) | `src/auth/routes.js` |
| Which workspace a Google user lands in | `src/auth/google-signin.js` (`signInWithGoogle`) |
| Private beta: approved list, sign-in check, approve link from the early access email, welcome email | `src/core/beta/` (`beta-access.js`, `approve.js`), `src/http/beta.js`, `scripts/beta-approve.js` |
| Google OAuth client (URLs, token verification) | `src/integrations/google/oauth.js` |
| Workspaces (Google domain ↔ workspace) | `src/core/workspaces/workspace-service.js` |
| Users and memberships | `src/core/users/user-service.js`; each person's time zone (browser-detected or set in Settings, used by the daily digest): `src/core/users/timezone.js`, `src/http/timezone.js`, `public/scripts/timezone.js` |
| Invites (validate, join) | `src/core/invites/invite-service.js` |
| Create a decision (single write path for new code) | `src/core/decisions/decision-service.js` (`createDecision`) |
| Transcript → decisions pipeline (dedupe, extract, auto-save) | `src/ingestion/pipeline.js` (`ingestTranscript`) |
| Google Meet: connect/settings routes, token storage, API client | `src/integrations/google/{routes,connections,meet-client}.js`; what each permission is for, shown before Google's consent screen (every Connect link): `src/views/google-connect.html` |
| Privacy policy, terms and security page (public `/privacy`, `/terms`, `/security`, EN/ES; English binds) and ready answers to customers' security questionnaires | `src/views/legal/` (`page.html` + `<doc>.<lang>.html`), `src/http/legal.js`, `docs/security/questionnaire.md`; linked from login and the sidebar. When a Google scope, a provider, a use of data or a security control changes, update both languages (new date), the connect page, `/security` and the questionnaire in the same PR |
| A lost Google connection (revoked or expired): an email to the person the day it happens plus one reminder 3 days later, the morning summary opens with a reconnect notice (sent with nothing new on the first morning and Mondays); the poller catches up on reconnect | `src/integrations/google/reconnect-notices.js` (`sendReconnectNotices`, run by `src/jobs/ops-alerts.js`), `lostConnectionNotice` in `src/jobs/daily-digest.js`, `googleReconnectEmail` in `src/utils/n8n-client.js`; spec `docs/specs/2026-10-lost-google-connection.md` |
| MCP connector: Corteza in Claude, ChatGPT and other AI assistants (remote MCP server at `/mcp`, OAuth 2.1 with the same Google sign-in, read tools and prompts (incl. `whats_new` and `list_to_review`), acts as the person, never sensitive items; v2 `write` scope: record decisions, update and add action items, answer questions, confirm or dismiss captured outcomes (`review_outcome`), always preview → `apply_change` → `undo_change` within 24 h, marked `changed_via`; Settings → AI assistants to disconnect and undo, admin switches `ai_assistants_enabled` (default `MCP_DEFAULT_ENABLED`) and `ai_assistants_write_enabled`) | `src/auth/oauth-server.js` (OAuth provider for the SDK's `mcpAuthRouter`), `src/http/oauth-consent.js` (consent page), `src/integrations/mcp/` (`server.js`, `tools.js`, `changes.js`), `src/http/mcp-settings.js`, `public/scripts/settings-assistants.js`; specs `docs/specs/2026-10-mcp-connector.md`, `docs/specs/2026-10-mcp-v2-write.md`, `docs/specs/2026-12-mcp-review-and-whats-new.md`; usage (`mcp_tool_called`, `mcp_prompt_used`) queries in `docs/analytics/funnel.md` |
| My action items in Google Calendar (Settings, off by default: each person's own open action items with a due date, sensitive ones included, as tasks in a "Corteza" list of their Google Tasks; both ways while on: done / date in Google come back "via Google Tasks"; off: nothing more either way, the tasks stay; a Reconnect after a lost connection asks for Tasks again when the sync was on) | `src/core/actions/google-tasks-sync.js` (`syncPerson`, run by `src/jobs/meet-poller.js`), `src/integrations/google/tasks-client.js`, `connections.hasTasks` / `TASKS_SCOPE` (asked only from Settings: `/integrations/google/connect?tasks=1`), `PUT /api/integrations/google/tasks-sync`; spec `docs/specs/2026-10-google-tasks-sync.md` |
| Help chat (sidebar → Help: a Claude Managed Agent "Encarta" set up in the Anthropic Console answers from corteza.app's pages; `escalate_to_human` emails Cristian; ids only in Corteza, 20 messages a day per person, a spend cap per conversation; off unless `SUPPORT_AGENT_ID` and `SUPPORT_ENVIRONMENT_ID` are set) | `src/core/support/support-agent.js`, `src/http/support.js` (`POST /api/support/messages`, an event stream), `public/scripts/support-chat.js`; spec `docs/specs/2026-10-support-agent.md` |
| Google Meet: meeting → transcript text | `src/ingestion/sources/google-meet.js` |
| Google Meet poller (every 5 min) | `src/jobs/meet-poller.js` |
| Import past Google Meet meetings (list by period, background import jobs, extraction through the Message Batches API at half price) | `src/ingestion/meet-import.js`, `src/ingestion/batch-extraction.js` |
| AI extraction prompt (Claude); outcomes are written concise (a headline of at most 15 words, a why of at most 20 only when it adds something, a quote of at most 120 characters shown only in the detail; the eval reports words per headline and copying from the transcript) | `src/services/claude.js`, `writingStats` in `scripts/eval/score.js`; rewrite saved ones: `scripts/migrations/016-shorten-outcomes.js`; spec `docs/specs/2026-10-concise-outcomes.md` |
| AI usage and daily caps (per person and workspace, `ai_usage`) | `src/core/usage/ai-usage.js` (`recordAiUsage`, `checkAiBudget`, `requireAiBudget`) |
| Language outcomes are written in (detected from the spoken transcript, or fixed in Settings → Google Meet) | `src/core/language/detect.js`, `outputLanguage` in `src/services/claude.js`; translate saved ones: `scripts/migrations/006-translate-outcomes.js` |
| Decision types (decision, action_item, open_question, risk, …), outcome counts and labels | `src/core/decisions/types.js` (`countByType`, `describeOutcomes`), `public/scripts/outcome-labels.js` |
| Action items ("pendientes"): owners, due dates, status, link to decision; owners can be people without Corteza, by name ("Someone without Corteza" in the picker, never access or emails), and Everyone filters by person | `src/core/actions/` (`action-service.js` incl. `withNameOnlyOwners`, `owners.js`), `public/scripts/people.js` (`ownerPicker`); spec `docs/specs/2026-12-owners-without-corteza.md` |
| Action items a colleague's meeting assigns: same-task detection (already had it / already done), "new from a colleague" banner, sidebar count, digest line | `src/core/actions/colleague-assignments.js`, `public/scripts/assigned-badge.js`; backfill: `scripts/migrations/009-review-colleague-assignments.js` |
| Open questions & risks page and API (`/questions`, `/api/questions-risks`; answered / mitigated with a note, reopen; a risk that already happened closes as Acknowledged / Registrado: `resolution_kind: 'acknowledged'`, grey chip, offers an action item when none is open; spec `docs/specs/2026-12-risk-acknowledged.md`) | `src/core/decisions/questions-risks.js`, `src/http/questions-risks.js`, `src/views/questions.html`, `public/scripts/questions.js` |
| Topic threads (a question, its risks, decisions and next steps about one subject: `topic_id`/`topic`, Linked section, "Part of" chip, close-the-loop prompts, "Next step on" in the morning email) | `src/core/topics/` (`topics.js` grouping per capture, `thread-service.js` reads by access), `public/scripts/close-loop.js`; closing an action item (done: "Does this also resolve…?"; cancelled: "left with no action items"): `src/core/actions/close-loop.js`, spec `docs/specs/2026-10-close-loop-actions.md`; spec `docs/specs/2026-10-topic-threads.md`; backfill: `scripts/migrations/010-topic-threads.js`. The thread as a unit (status line "Open 12 days · next step: …", thread view at `/questions?topic=`, Use as answer, Not related with `unlinked_topics`): `src/core/topics/{thread-view,thread-edits}.js`, `src/http/threads.js`, spec `docs/specs/2026-10-thread-as-unit.md` |
| Sensitive topics (layoffs, people leaving, low performance, pay, health, legal, restructurings that name people: visible only to `private_to`, with the whole thread; detected by the extraction, spread to threads, marked by hand) | `src/core/privacy/sensitive.js` (`ownerIdsFor`, `setSensitive`, `spreadSensitivity`), `src/http/sensitive.js` (`PUT /api/sensitive`), `public/scripts/sensitive.js`; spec `docs/specs/2026-10-sensitive-topics.md` |
| Cross-meeting links (a new outcome joins earlier meetings' threads on the same subject and suggests closing the questions, risks and action items it resolves; a new decision that changes an earlier one suggests marking it replaced (`replaced_by`), one that repeats it counts as "Decided again" (spec `docs/specs/2026-12-decisions-revisited.md`); "This may close" on the review card and detail modal; on per Google domain with `CROSS_MEETING_LINKS_DOMAINS`) | `src/core/links/` (`cross-meeting.js` linking, `close-links.js` close/undo), `public/scripts/may-close.js`; spec `docs/specs/2026-10-cross-meeting-links.md`; pending reviews: `scripts/migrations/014-cross-meeting-links.js` |
| Decide and close (type a decision on Search or Home's ask box, e.g. "Decidimos no ir por ISO 27001": Corteza finds the open questions, risks and action items it settles, you confirm, it records the decision and closes them; "no longer applies" cancels action items; undo) | `src/core/agent/decide.js` (`previewDecision`, `recordDecision`, `undoDecision`), `src/http/decide.js` (`/api/decide/preview`, `/api/decide`, `/api/decide/:id/undo`), `public/scripts/decide-card.js`, decision words shared with the server: `public/scripts/decide-words.js`; reuses `core/links` (candidates, `applyLinks`, `closeLinks` with relation `drops`); spec `docs/specs/2026-10-decide-and-close.md` |
| Action items page and API (`/actions`, `/api/action-items`, `/api/people`) | `src/http/action-items.js`, `src/views/actions.html`, `public/scripts/actions.js`; inside a decision's detail: `public/scripts/decision-actions.js` |
| Extraction eval (labeled transcripts, scoring, real-meeting export and draft labels) | `scripts/eval-extraction.js`, `scripts/eval/{score,export-meetings,draft-labels}.js`, `test/fixtures/extraction/` (synthetic only; real meetings stay outside the repo). Research and plan: `docs/research/extraction-quality.md` |
| Product roadmap (what to build next, go-to-market) | `docs/ROADMAP.md` |
| Scheduled agents (Claude Code routines): weekly review that keeps onboarding, privacy/terms, Google permissions and the website true after each week's changes (Fri 16:00 Spain time, PRs only); the weekly blog post lives in the website repo (`docs/agents/weekly-blog-post.md`) | `docs/agents/weekly-review.md` |
| Google verification / launch checklist (scope justifications, `drive.readonly` test, brand steps) and the demo video script | `docs/launch/google-verification.md`, `docs/launch/demo-video-script.md` |
| Embeddings / semantic search (answer + sources used, keyword fallback, source feedback, open action items for "what's pending from Ana?" and for a meeting named in the question, from all its sessions, like meeting prep) | `src/services/embeddings.js`, `src/services/semantic-search.js`, `src/core/search/relevance.js`, `src/core/search/action-items.js`, `src/http/search-feedback.js`, `public/scripts/ai-search.js` |
| App sidebar (one for every page: Home, Action items, Questions & risks, Search, Settings) | `src/views/partials/sidebar.html`, injected at `<!-- SIDEBAR -->` by `renderView` in `src/http/page-partials.js`. Change it there, never per page |
| First-run onboarding on Home (4 steps: connect Meet, Search, Action items, company context for admins; once per person, reopened from the sidebar's "How it works") | `src/views/partials/onboarding.html` (injected at `<!-- ONBOARDING -->` by `renderView`), `public/scripts/onboarding.js`, `src/http/onboarding.js`, `src/core/onboarding/onboarding-service.js` |
| Confirm / dismiss AI-captured outcomes (Needs review, undo, dismiss reasons that feed the extraction's examples) | `src/core/decisions/review-service.js`, `src/http/decision-review.js`, `public/scripts/outcome-review.js` |
| Outcome detail modal (shared by Home and Search; per type: a risk shows who raised it and its mitigation, an open question its answer and who has to answer it) | `src/views/partials/detail-modal.html`, injected at `<!-- DETAIL_MODAL -->` by `renderView` in `src/http/page-partials.js`; filled by `openDetailModal` in `public/scripts/dashboard.js` |
| File/transcript parsing (txt, md, vtt, srt, pdf, docx) | `src/utils/text-extractors.js` |
| Web transcript extraction + suggestion review | `src/routes/ai-extract-web.js` |
| Slack commands and Slack transcript flow | `src/routes/slack.js`, `src/routes/ai-decisions.js` |
| Meeting summary to Slack (each person connects one channel in Settings: Slack OAuth with only `incoming-webhook`, webhook stored encrypted in `slack_summary_connections`; sent once when the meeting's owner finishes reviewing it, through `reviewEvents` in `review-service`; never sensitive items; "Sent to Slack · #channel" / Send to Slack on Home → Meetings; a broken webhook shows Reconnect) | `src/core/meetings/meeting-summary.js` (`meetingSummary`, `slackMessage`), `src/integrations/slack/summary.js`, `src/http/slack-summary.js`, `public/scripts/settings-slack.js`; spec `docs/specs/2026-12-slack-meeting-summary.md` |
| Product analytics (PostHog, server-side: `track`, `identify`, `trackAiGeneration`; counts and ids only, never meeting content). Same PostHog project as the website: the site identifies an early access requester by their email, `beta_approved` uses that id, and sign-in joins it with the user (`linkWebsiteVisitor`), so one funnel runs from the site to activation | `src/integrations/posthog/client.js`, `docs/analytics/funnel.md` |
| Ops monitoring: errors to Sentry (`reportError`, scrubbed: no content), Claude billing/auth alerts (every Anthropic client from `createAnthropic`), alerts by email every 15 min (failed captures, poller stopped, morning summaries failing, lost Google connections), each person's capture status in Settings, nightly encrypted backups | `src/integrations/sentry/client.js`, `src/integrations/anthropic/client.js`, `src/core/ops/alerts.js`, `src/jobs/ops-alerts.js`, `.github/workflows/backup.yml`, `scripts/ops/`, restore guide `docs/ops/restore.md`; spec `docs/specs/2026-10-ops-monitoring.md` |
| Email (Resend) | `src/utils/n8n-client.js` (historical name; it's Resend, not n8n) |
| Background jobs | `src/jobs/` (daily digest: the one routine email, per person, 8:00 in each person's time zone; counts plus the text of their own due/overdue action items and the open question each is a next step on, and meeting prep (below); weekly digest; re-engagement) |
| Morning partner (a personality writes the daily summary's subject and first line, and Home's headline: The Sergeant, The Sarcastic Colleague; fixed EN/ES line library, no AI; picked in Settings, default `DIGEST_DEFAULT_VOICE`) | `src/core/digest/` (`voice.js`, `lines/`, `voice-settings.js`), `src/http/digest-voice.js`, `public/scripts/settings-digest-voice.js`; voice rules in the design skill; preview: `node .claude/skills/corteza-design/scripts/preview-digest.js`; spec `docs/specs/2026-10-morning-partner.md` |
| Meeting prep in the morning summary (today's calendar meetings, each with what is open from its own earlier sessions: matched by Meet code, then title, never by attendees; everyone's open items, questions and risks, closed since last time; a new 1:1 suggests what you share; optional calendar scope; also on Home, Prepare your day) | `src/core/briefs/meeting-prep.js`, `src/integrations/google/calendar-client.js` (`meetingCodeOf`), `meet-client.listConferenceRecordsForMeetingCode`, `connections.hasCalendar`; spec `docs/specs/2026-10-meeting-prep-series.md` |
| Home (close the loop: the morning partner's headline, boxes for my action items / questions to answer / open risks, Prepare your day, ask across meetings, review queue; tabs Overview and All outcomes) | `GET /api/home`: `src/http/home.js` → `src/core/home/overview.js` (`buildHomeOverview`), `src/core/home/headline.js` (`buildHeadline`); `public/scripts/home-overview.js`; spec `docs/specs/2026-10-home-overview.md`. Prepare your day (today's meetings still ahead with their meeting prep, mark as done in place; Google part cached 10 min): `GET /api/home/today` → `src/core/home/today.js` (`buildToday`), `public/scripts/home-today.js`; spec `docs/specs/2026-10-home-today.md` |
| Home → Meetings (the person's own meetings, newest first, each with what came out of it: opens in place with confirm / dismiss and Confirm all; skipped and failed ones have Capture anyway / Try again through the import; "Logged by hand" per day; `/dashboard?tab=meetings&meeting=<id>`) | `src/core/meetings/meetings.js` (`listMeetings`, `meetingOutcomes`), `src/http/meetings.js` (`GET /api/meetings`, `/api/meetings/outcomes`), `public/scripts/home-meetings.js`; spec `docs/specs/2026-10-meetings-view.md` |
| Dashboard UI (the All outcomes tab) | `src/views/dashboard-new.html` + `public/scripts/dashboard.js` + `public/scripts/dashboard-new.js` (click-to-edit in the detail modal: `public/scripts/inline-edit.js`) |
| App languages (English and Spanish: dictionaries, `t()`, per-person language from Settings or the browser; emails in the recipient's language: `memberLanguage`, `getEmailLanguage`, `email.*` keys) | `src/core/i18n/i18n.js`, `public/i18n/{en,es}.json`, `public/scripts/i18n.js`, `src/core/users/language.js`, `src/http/language.js`; glossary in the design skill; spec `docs/specs/2026-10-i18n.md` |
| UI and UX rules (principles, colors, components, copy, accessibility) and screenshots of every page with fake data | `.claude/skills/corteza-design/` (`/corteza-design`; `scripts/preview.js`, `reference/`). Read it before changing any page. Read-only page auditor: `.claude/agents/ux-auditor.md` (one per page, in parallel) |
| Settings UI | `src/views/settings-new.html` + `public/scripts/settings-new.js` (+ `settings-integrations.js` for Google Meet, `settings-context.js` for Context for the AI) |
| Context for the AI (company: description, glossary, documents, admins edit; personal: role, focus, glossary) and how it reaches the extraction prompt | `src/core/context/context-service.js` (`buildContextBlock`), `src/http/ai-context.js`; documents from Google Drive (Picker + `drive.file`, Update from Drive): `src/integrations/google/drive-files.js`, `public/scripts/settings-drive.js`, spec `docs/specs/2026-10-context-from-drive.md`; used by `extractDecisionsFromTranscript` (options `userId`, `personName`, or a ready `context` string in the eval) |
| Chrome extension | `browser-extension/` |
| DB migrations (manual, idempotent) | `scripts/migrations/` |
| Field encryption of meeting content (per-workspace keys wrapped by `DATA_KEK`, transparent collection wrapper, crypto-shredding) | `src/core/crypto/` (`keys.js`, `fields.js`, `collections.js`, `aead.js`); spec `docs/specs/2026-10-workspace-encryption.md`; existing data: `scripts/migrations/012-encrypt-workspace-data.js` |
| Tests | `test/unit/`, `test/integration/`, helper `test/helpers/db.js` |
| Old docs (historical, may be wrong) | `docs/archive/` |

## Conventions and rules

- **New action items go through `createActionItem`** (`src/core/actions/action-service.js`), never into `decisions`.
- **Naming:** in the UI, everything captured from a meeting is an **outcome**; a *decision* is one type of outcome, next to action items, open questions and risks. Say "decisions" only for `type: 'decision'`. Code, collections and APIs keep the `decisions` name.
- **New decisions go through `createDecision`** (`src/core/decisions/decision-service.js`); new transcript sources are adapters in `src/ingestion/sources/` that call `ingestTranscript`.
- **Every decision has a `space_id`.** The dashboard filters by space. When there's no space picker, a person's captures go to their **personal space** (`ensurePersonalSpace(workspaceId, userId)` in `src/services/spaces.js`; private, created at sign-in). Only captures with no Corteza user behind them (Slack) use `ensureDefaultSpace(workspaceId)`.
- **Colleagues never see each other's data.** Anything that lists or counts workspace data (outcomes, meetings, exports, tags) filters by `getUserAccessibleSpaces` or by the signed-in `user_id`, never by `workspace_id` alone.
- **Sensitive topics stay with one person.** A `sensitive` outcome or action item lives in `private_to`'s personal space, and an action item's `owner_ids` holds only `private_to` (`ownerIdsFor` in `src/core/privacy/sensitive.js`). Never grant access to an action item other than through spaces or `owner_ids`, and write `owner_ids` only through `ownerIdsFor`.
- **Spaces stay out of sight while someone has one.** Space controls carry `data-multi-space` and are hidden when the page sets `body.single-space` (1 space). Never show a colleague's personal space, not even to admins.
- **Every visible text in both languages.** Add the key to `public/i18n/en.json` and `es.json` (glossary in the design skill) and use `{{t:key}}` in views or `t('key')` in scripts; plurals are `{ one, other }` objects. `test/unit/i18n.test.js` fails when a key is missing in a language.
- **Browser output:** anything from users, meetings or the AI goes through `escapeHtml` (it escapes quotes too) before `innerHTML`, or use `textContent`. Values passed to inline handlers use `jsArg(value)` (`onclick="fn(${jsArg(name)})"`), never `'${value}'`. Styles come from the built `public/styles/tailwind.min.css` (`npm run build:css`), never the Tailwind CDN; the CSP allows no third-party scripts (one exception: Google's Drive Picker, on the Settings page only, via `allowDrivePicker`).
- **Request input:** JSON bodies are parsed once, globally, and requests with MongoDB operator keys (`$ne`, …) or `__proto__` are refused (`src/middleware/input-safety.js`). That's a safety net: still check types (`typeof x === 'string'`) before using a value in a query. Don't read `req` streams by hand (use `req.body`); after a multer upload, add `rejectOperatorKeys`.
- **Workspace isolation:** never trust a `workspace_id` from the request body or query. Use the session's (`req.session.user.workspace_id`), or `requireWorkspaceAccess`.
- **Joining a workspace:** only through Google sign-in (same `hd` domain, or an invite link). Never trust the email's domain, only Google's `hd` claim. See `signInWithGoogle` in `src/auth/google-signin.js`.
- **User IDs:** memberships keep their own `user_id` (legacy Slack/email IDs). The session uses the membership's `user_id`, and decisions reference it.
- **New code goes in the target layout** (`src/core`, `src/integrations`, `src/auth`; see `docs/ARCHITECTURE.md`). Older code in `src/routes` and `src/services` moves there over time.
- **AI assistants (MCP) act as the person.** Every MCP tool goes through `src/integrations/mcp/tools.js`: the person's spaces and owned items only (the same services as the pages), sensitive items always left out, results as compact cards with links. Never add a tool that reads by `workspace_id` alone. Writes go only through `src/integrations/mcp/changes.js`: a preview first (writes nothing), `apply_change` re-checks the same permission as the app's route and applies exactly what was previewed, every change can be undone and carries `changed_via`.
- **AI calls are metered.** A new Claude call records itself with `recordAiUsage` (workspace, person, feature), and a route people trigger gets `aiRateLimiter` and `requireAiBudget`. Never add an AI route without them.
- **Errors are reported, scrubbed.** A background job's `catch` calls `reportError(error, { job, workspace_id })` (`src/integrations/sentry/client.js`); never pass content as a tag. New Anthropic clients come from `createAnthropic` (`src/integrations/anthropic/client.js`), never `new Anthropic`, so a billing failure raises the ops alert.
- **Analytics never carries meeting content.** PostHog events (`track` in `src/integrations/posthog/client.js`) hold counts, types and ids. Never send transcripts, outcome text, search questions or answers, or AI context, and don't wrap the AI clients with PostHog's LLM tracing (it sends the prompts).
- **Meeting content is encrypted per workspace** (`src/core/crypto/`, fields in `fields.js`). `getDatabase()` and the collection getters encrypt and decrypt for you. Never filter a query on an encrypted field (`text`, `rationale`, `evidence_quote`, titles…): it can't match ciphertext (CI throws). Filter on ids/dates in the database, then match text in memory (see `KEYWORD_SEARCH_LIMIT`). `getRawDatabase()` only for `core/crypto` and migrations. A new content field goes in `FIELD_PATHS`.
- **Transcripts are never stored**, whatever the source (Meet, uploads, Slack): only outcomes, plus a transcript's hash, file name and counts.
- **Logs carry no meeting content or secrets.** Server logs (`console.log`) hold ids, counts, types and lengths: never search questions, transcripts, meeting titles, file names, outcome text, AI replies, request bodies, tokens or keys.
- **Secrets:** per-workspace credentials are encrypted with `src/utils/encryption.js`. Never commit keys; `*.pem` and `*.crx` are gitignored.
- **Performance:**
  - Never send `embedding` to the browser; project it out.
  - Keep static assets ahead of the session middleware.
  - Avoid a query per item: use one aggregate or one `$in` query, as `core/spaces/list-spaces.js` does.
  - Pages that run `dashboard.js` get the user and spaces preloaded (`routes/dashboard.js` → `window.__CORTEZA_BOOTSTRAP__`). Keep them working without the preload.
- **Types:** the code is JavaScript checked by TypeScript (`npm run typecheck`, no build step). JSDoc on exported functions is the type: keep `@param`/`@returns` accurate, mark optional ones `[name]`, and type query values before use (`typeof x === 'string'`). What's in the session is declared in `src/types/session.d.ts`. New folders go into `tsconfig.json`'s `include` once they pass.
- **Dependencies:** everything `require`d is declared in `package.json` (not only reached through another package). A high or critical `npm audit` finding in production dependencies fails CI.
- **Style:** CommonJS, async/await, JSDoc comments on exported functions, and the existing emoji-prefixed `console.log` style for server logs. Match the surrounding code.
- **Tests:** new services get unit tests. Anything that touches MongoDB goes in `test/integration/` using `setupTestDatabase()`, which gives each file its own throwaway database.
- **Docs:** when you change architecture, data shape or env vars, update `docs/ARCHITECTURE.md`, `.env.example` and this file in the same PR.

## Roadmap (Google Workspace refocus)

The full plan and target module layout are in `docs/ARCHITECTURE.md`. Phases:

0. **Stabilize:** default spaces, security fixes, cleanup, tests and CI. *(done)*
1. **Restructure:** single decision write path (`core/decisions`), `app.js`/`server.js` split, Slack optional. (`workspaces`/`users` collections were added in Phase 2.)
2. **Google sign-in:** Google OIDC with domain workspaces. Magic link, passwords and Slack login are removed. *(done)*
3. **Google Meet auto-capture:** "Connect Google", Meet transcript and Gemini notes poller, auto-save pipeline. *(done; see `docs/integrations/google-meet.md`)*
4. **Slack input-only:** "Connect Slack" from Settings, events mapped to workspaces.
5. **Docs and cleanup.**

**Next (approved Sept 2026): `docs/ROADMAP.md`.** It covers ready-to-sell work (Google verification, extraction v2, decision lifecycle, onboarding, billing) and follow-through (action items, owners, nudges, cross-meeting progress detection, pre-meeting briefs). Read it before starting new product work.
