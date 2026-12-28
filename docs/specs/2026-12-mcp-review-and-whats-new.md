# MCP connector: review from the chat, "what's new", and usage numbers

Status: built (Dec 2026). Step 1 of strengthening the connector: more people work through an AI
assistant than through the app's pages, so the assistant has to do the daily loop by itself.

## Why

- Every meeting leaves AI-captured outcomes in **Needs review**. Until now only the app could confirm
  or dismiss them, so someone working from Claude or ChatGPT still had to open Corteza.
- "What happened since yesterday?" is the first question people ask an assistant in the morning.
  Answering it took four or five read tools.
- We track each tool call, but not prompts, and there was no ready query that says how many people
  use Corteza through an assistant versus the app.

## Tools

### Read (scope `read`)

- **`list_to_review`** (`limit` 1–20, default 10): the outcomes the AI captured and nobody confirmed or
  dismissed, newest first. It uses the same rule as Home's review queue: the person's spaces, their own
  captures (an admin sees every capture in their spaces), never sensitive ones. Each card adds the
  quote it came from (at most 120 characters) so the person can judge it, plus `total`.
- **`whats_new`** (`since`: YYYY-MM-DD or an ISO date-time; default the last 24 hours; at most 14 days
  back; a future date counts as now; anything else is an error). It returns:
  - outcomes captured in the person's spaces (decisions, questions and risks, with counts per type);
  - open action items assigned to the person;
  - questions and risks closed;
  - action items finished (done or cancelled) in their spaces or owned by them;
  - how many outcomes wait for their review.
  Sensitive items never appear.

### Write (scope `write`): preview first, like the rest

- **`review_outcome`** (`id`, `action`: `confirm` | `dismiss`, `reason` for a dismissal: `not_relevant`,
  `not_an_outcome`, `inaccurate`, `duplicate`, `about_a_person`). The preview writes nothing.
  `apply_change` re-checks that the outcome is still waiting for this person's review, then:
  - confirm: `confirmDecision`, the same as the app's Confirm (it feeds the extraction's examples), plus `changed_via`;
  - dismiss: `dismissDecision`, the same as the app's Dismiss (the snapshot and reason feed the extraction).
- **Undo** (24 h, `undo_change`):
  - a confirm goes back to Needs review and its approved example is removed;
  - a dismissal comes back with the same number (`restoreDecision`).
- Settings → AI assistants lists it as "Outcome reviewed".

### Prompts

- **`review_my_meetings`**: goes through what's waiting for review, one at a time, and confirms or
  dismisses with the person.
- **`whats_new`**: a short summary of what changed since yesterday (or a date they give).

## Measuring

- `mcp_tool_called` (tool, count, client, error) and `mcp_change_previewed` / `applied` / `undone` (kind)
  were already sent. New: **`mcp_prompt_used`** (prompt name, client). As always, only names, counts and
  ids are sent, never arguments or content.
- `docs/analytics/funnel.md` → "Assistants vs the app" has the PostHog queries: weekly people
  using the connector versus the app, and which tools and prompts they use.

## Not in this step

These are the next steps of the plan, still to be chosen:

- outgoing webhooks or Zapier;
- the meeting summary sent to Slack or Google Chat;
- listing Corteza in the Claude and ChatGPT connector directories.

## Tests

The tests are in `test/integration/mcp-write.test.js`. They check that:

- `list_to_review` shows only the caller's own pending captures: never sensitive ones, already reviewed ones or a colleague's;
- confirm → apply → undo puts the outcome back in the queue;
- dismiss → apply → undo restores it;
- `review_outcome` can't find sensitive outcomes, reviewed ones or a colleague's;
- `whats_new` respects the date window and leaves out sensitive items;
- `sinceDate` handles the default, the 14-day cap, a future date and an invalid date.
