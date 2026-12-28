# Decisions revisited: a new decision that changes or repeats an earlier one

**Status:** approved and built (Dec 23, 2026) · **Owner:** Cristian · **Roadmap:** C1 (conflict and
re-litigation detection) · **Builds on:** `docs/specs/2026-10-cross-meeting-links.md`

## Problem

Teams decide something, and weeks later they decide it again, or decide the opposite, without
noticing. Two examples:

1. **It changes.** In August, Weekly Ops decided "We launch the new pricing in March". In November,
   another meeting decided "We move the pricing launch to May". Both decisions sit in Corteza as
   current. Search can answer with either one, and nobody knows which one holds.
2. **It comes back.** "We don't pursue ISO 27001 this year" was decided in September and again in
   October and December. Each meeting spent time on it as if it were new. That is the re-litigation
   the blog writes about ("Why your team keeps re-making the same decisions"), and nothing in Corteza
   shows it.

Cross-meeting links already compare each new outcome with earlier ones on the same subject, earlier
decisions included, but only to close questions, risks and action items. Earlier decisions are
passed to Claude as context and never judged.

## Behavior (acceptance criteria)

1. **Same linking step, two new relations.** When a meeting is captured, the cross-meeting linking
   call also judges each pair of a new decision and an earlier decision on the same subject:
   - **`changes`:** the new decision replaces, reverses or modifies the earlier one. Examples: a new
     date, a new owner, a different choice, or "we no longer do X".
   - **`repeats`:** the new decision decides the same thing again, with no real change.
   - **`none`:** related subject, but neither. A decision that builds on an earlier one ("We hired
     Florencia" after "We hire a designer this quarter") is not a change.
   - Each judgement keeps a one-line reason. Precision first: when unsure, `none`.
2. **No extra AI call.** Candidates and the Claude call are the ones cross-meeting links already
   make. Only the prompt and the parsing change, so the cost per meeting stays at one call at most.
3. **"This changes an earlier decision" (review card and detail modal).** A new decision with a
   `changes` link shows, above its "This may close" list, the earlier decision with its meeting,
   date and the reason. It carries a checkbox, checked by default: **Mark the earlier decision as
   replaced**.
   - **Confirm** confirms the new decision and marks the checked earlier decision as replaced:
     `replaced_by: { id, at, by }` on the earlier decision.
   - **Undo** (the same toast as today) takes the mark off.
   - **Dismiss** changes nothing.
   - For a decision that needs no review, the detail modal shows the same line with a **Mark as
     replaced** button.
4. **"Already decided on <date>" (repeats).** A new decision with a `repeats` link shows a note: the
   earlier decision, its meeting and date. Nothing is closed or replaced. The earlier decision counts
   it: **"Decided again: 3 times"** in its detail, with the dates and meetings, so a leader can see
   which subjects keep coming back.
5. **A replaced decision stays, marked.**
   - Its detail shows "Replaced by: <new decision> (<meeting>, <date>)" with a link.
   - Lists (Home's All outcomes, Meetings, the thread view) show it muted with a "Replaced" label.
   - Search answers prefer the current decision: replaced ones can still be sources, labeled
     "Replaced", and the answer says which one holds.
   - The MCP tools show `replaced_by` on the card. `search_outcomes` and `get_thread` keep replaced
     decisions, labeled, so an assistant doesn't present them as current.
6. **Thread view.** In a thread (`/questions?topic=`), decisions read as a timeline: the current one
   first, replaced ones under it with their dates.
7. **Privacy.** The same rules as cross-meeting links:
   - candidates only from spaces the meeting's owner can access;
   - a link is shown only to people who can see both decisions;
   - sensitive decisions only to `private_to`, and a sensitive thread stays sensitive.
8. **Rollout.** Behind the same switch as cross-meeting links (`CROSS_MEETING_LINKS_DOMAINS`), today
   on for ninjaexcel.com only. Wider once the eval passes (below).
9. **Existing data.** `scripts/migrations/014-cross-meeting-links.js` gains the new relations, so a
   dry run on the current queue shows what it would flag. Dry run unless `--apply`.

## Data

- `decisions.resolves` (from cross-meeting links) also holds `{ kind: 'decision', id, relation:
  'changes'|'repeats', reason, status }`. `reason` is already encrypted (`FIELD_PATHS`).
- `decisions.replaced_by`: `{ id, at, by }` on the earlier decision. Ids and dates only, not
  encrypted.
- "Decided again" isn't stored: it's the later decisions whose `resolves` has a `repeats` entry for
  this one (`decisionHistory` in `src/core/links/close-links.js`), so a dismissed outcome (deleted)
  stops counting by itself.
- No new collection. No migration of existing documents beyond the dry-run script.

## Out of scope (next steps)

- Merging a repeated decision into the earlier one.
- Replacing by hand, without a suggestion ("This replaces…" picker).
- A leaders' view of the subjects that come back most (roadmap C4).
- Changes in the morning summary ("Yesterday's Weekly Ops changed 1 earlier decision").

## Test plan

- **Unit:**
  - `parseLinks` accepts `changes`/`repeats` only between two decisions, and drops them for other
    types;
  - the prompt lists earlier decisions with their date and meeting;
  - the Confirm payload with a replaced decision.
- **Integration:**
  - the pipeline flags "launch in March" → "launch in May" as `changes`;
  - Confirm marks the earlier decision replaced, and Undo clears it;
  - a `repeats` link adds to "Decided again";
  - a colleague's private decision is never a candidate.
- **Eval:** labeled pairs of decisions (changes / repeats / builds on / unrelated) in
  `test/fixtures/extraction/`. Precision of at least 0.85 for `changes` before it goes past
  ninjaexcel.com. A wrong "Replaced" hides a decision that still holds, so it costs trust.

## Decided (Dec 23, 2026)

1. **Search:** replaced decisions stay in answers, labeled "Replaced"; the answer gives the decision
   that holds.
2. **"Decided again":** visible to everyone who can see the decision.
3. **Rollout:** ninjaexcel.com first, with cross-meeting links (`CROSS_MEETING_LINKS_DOMAINS`),
   wider once the eval passes.

## Where it lives

- Linking: `src/core/links/cross-meeting.js` (`REVISIT_RELATIONS`, prompt, `parseLinks`; replaced
  decisions are left out of the candidates).
- Replace, undo, history: `src/core/links/close-links.js` (`closeLinks`, `reopenLinks`,
  `decisionHistory`), `GET /api/decisions/:id/links` adds `replaced_by` and `decided_again`.
- Browser: `public/scripts/may-close.js` ("This revisits an earlier decision", History in the
  detail), "Replaced" in All outcomes, Meetings and Search.
- Search answers: `describeSource` in `src/services/semantic-search.js`. MCP: `outcomeCard` in
  `src/integrations/mcp/tools.js` (`status: 'replaced'`, `replaced_by`).
