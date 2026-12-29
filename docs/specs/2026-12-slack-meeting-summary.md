# Meeting summary to Slack

Status: spec, for review (Dec 2026). Part of strengthening integrations: people work in Slack and
in AI assistants more than in Corteza's pages, so what a meeting decided should reach them there.

## What it does

Each person can connect **one Slack channel** in Settings. When they finish reviewing a meeting,
Corteza posts that meeting's summary to the channel:

- decisions;
- action items, with owner and due date;
- open questions and risks;
- a link back to the meeting in Corteza.

Sensitive items never leave Corteza.

## Decisions (Dec 29, Cristian)

| Question | Decision |
|---|---|
| When | When the meeting has been **reviewed**: its last AI-captured outcome waiting for review is confirmed or dismissed. Nothing unreviewed is ever posted. |
| Where | **One channel per person**, chosen in Settings when connecting. |
| What | **Everything but sensitive items**: decisions, action items, open questions, risks. |

## Connecting (Settings → Integrations → "Meeting summaries in Slack")

1. **Connect Slack** opens Slack's own consent screen. The request asks only for the `incoming-webhook` scope, through Slack OAuth v2 with Corteza's existing Slack app. Slack shows its own channel picker, so the person chooses the channel there and pastes no URL.
2. Corteza stores what Slack returns, per person:
   - the webhook URL, encrypted with `src/utils/encryption.js`;
   - the channel name;
   - the Slack workspace name.
3. Settings shows "Summaries go to **#producto** (Acme Slack)" with:
   - **Send a test**: a short message, so the person sees it works;
   - **Change channel**: connects again;
   - **Disconnect**: deletes the stored webhook.
4. This connection is separate from the existing Slack install used for `/decision`. It grants no identity and no sign-in. Slack stays out of sign-up and login, as CLAUDE.md requires.

## When a summary is sent

- **The trigger:** after a review action (Confirm, Dismiss, Confirm all; also `review_outcome` from an AI assistant, which uses the same `review-service`), Corteza checks the meeting. A summary is sent when all of these hold:
  - the meeting is the reviewer's own (their `ingestions` row);
  - nothing from it is still waiting for review;
  - it has at least one outcome or action item that isn't sensitive or dismissed;
  - no summary has been sent for it yet (`ingestions.slack_summary_sent_at`).
- **The check runs in the background:** a Slack error never fails the review.
- **No connection:** nothing happens.
- **Home → Meetings:** a reviewed meeting shows "Sent to Slack · #producto". A meeting that didn't send (no connection then, or an error) shows **Send to Slack**. "Send again" posts it again; useful after fixing an outcome.

## The message (Block Kit, in the person's language)

```
Planificación comercial · Dec 29                       (meeting title and date)
Decisions
• Lanzar el plan anual en enero
Action items
• Ana prepara la página de precios · Ana · Jan 10
• Revisar el contrato · Bruno · no date
Open questions
• ¿Quién aprueba descuentos mayores al 30%? · Bruno
Risks
• El proveedor se atrasa
Open in Corteza →                                      (/dashboard?tab=meetings&meeting=…)
Shared by Cristian from Corteza
```

- **Contents:**
  - up to 10 items per section, then "and N more" (the link has the rest);
  - empty sections are left out;
  - dismissed items are never included;
  - replaced decisions are left out;
  - closed questions and risks show their state ("answered", "mitigated", "acknowledged").
- **Sensitive items** (`sensitive: true`) are always left out. If everything in a meeting is sensitive, nothing is sent.
- **Text formatting:** outcome text is escaped for Slack's mrkdwn (`&`, `<`, `>`), so it can't produce mentions or links.
- **Owners:** shown by name only, never as Slack @mentions. That avoids matching people across systems, and owners without Corteza work the same way.

## Failure

- **A broken connection:** Slack answers `invalid_token`, `channel_not_found`, `no_service` or a 404. Corteza then:
  - marks the connection broken (`broken_at`);
  - shows "Slack stopped accepting summaries: Reconnect" in Settings;
  - marks the meeting not sent, so Send to Slack appears.
- **Other errors:** network errors or a 5xx retry once and are then reported (`reportError`, ids only).
- **Ops alert:** none, because it's per person and visible in Settings.

## Data

| Where | What |
|---|---|
| New collection `slack_summary_connections` | One row per person: `workspace_id`, `user_id`, `webhook_url_enc`, `channel`, `team_name`, `connected_at`, `broken_at`. Unique on (`workspace_id`, `user_id`). |
| `ingestions` (existing) | New fields: `slack_summary_sent_at`, `slack_summary_channel`. |

- No transcript content is sent, only outcomes.
- Logs carry ids and counts only; never the webhook URL or message text.

## Privacy and legal (same PR as the build)

Meeting outcomes now leave Corteza to a place the person chooses. The build PR updates all of these, EN and ES, with a new date:

- `/privacy`: Slack as a destination the user turns on; what is sent; how to stop;
- `/security`;
- `docs/security/questionnaire.md`;
- CLAUDE.md: Slack is "an input source and, if a person connects it, where their meeting summaries go; never identity".

## Analytics (PostHog; counts only)

- `slack_summary_connected` and `slack_summary_disconnected`;
- `slack_summary_sent`, with `{ trigger: 'review' | 'manual', counts per type }`;
- `slack_summary_failed`, with `{ reason }`.

## Setup for Cristian (once)

In the Slack app (api.slack.com/apps → Corteza):

- turn on **Incoming Webhooks**;
- add the redirect URL `https://app.corteza.app/integrations/slack/summary/callback`.

No new env vars: it uses `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`. Without them, the Settings card isn't shown.

## Not in this

- Google Chat: same idea, a follow-up if Slack is used.
- Choosing a channel per meeting or per meeting series.
- Updating the Slack message when an item changes later; Send again posts a new one.
- @mentions of owners.

## Tests

- The trigger:
  - the last review of a meeting sends exactly once;
  - a meeting with pending items doesn't send;
  - a colleague's review doesn't send the owner's meeting;
  - a meeting with only sensitive items doesn't send.
- The message:
  - sensitive and dismissed items are left out;
  - mrkdwn is escaped;
  - long sections are capped at 10 with "and N more";
  - it's in Spanish or English depending on the person.
- Connection:
  - OAuth callback with a state check;
  - the webhook stored encrypted;
  - disconnect deletes it;
  - a broken webhook marks the connection and the meeting.
- A fake Slack server stands in for `hooks.slack.com` in tests; no real calls.
