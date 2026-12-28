# Risks that already happened: "Acknowledged"

Status: spec, for review (Dec 2026).

## Why

Today a risk is either **open** or **mitigated**. Some risks are not something you can still prevent:
they already happened. Example: "The sharp drop in sign-ups since Dec 18 puts Q1's PLG goals at risk".
You can act so it doesn't grow, but calling it "mitigated" is false, and leaving it open keeps it in
"Open risks" on Home, in the morning summary and in meeting prep forever.

Cristian's ask: keep it in the database and out of the open list, shown as **Acknowledged**
(ES **Registrado**) rather than mitigated.

## What changes

### Closing a risk: two ways

When you close a risk (Questions & risks page, detail modal, thread view), you choose between:

- **Mitigated** (ES **Mitigado**), as today: it was handled and is no longer a threat;
- **Acknowledged** (ES **Registrado**): it happened or can't be avoided. It is kept on record as
  a fact, with an optional note on what is being done about it.
  Note placeholder: "What are we doing about it? (optional)" / "¿Qué estamos haciendo al respecto? (opcional)".

Both take the risk out of every "open" list.
**Reopen** works the same for both, so a risk acknowledged by mistake goes back to open.

Open questions don't change: a question is only answered. This is for risks only.

### After acknowledging: a next step

An acknowledged risk usually needs action, so the confirmation shows the close-the-loop prompt:
**"Add an action item for this?"** (ES "¿Agregar un pendiente para esto?").
It is a text field, and the action item joins the risk's thread (`topic_id`), like other next steps.
It's optional; dismissing it closes the prompt.

### Where it shows

Wherever a closed risk shows today as "Mitigated", an acknowledged one shows **"Acknowledged"**
with its own chip color: neutral grey (decided), not the green of "mitigated", because it's not good news.
These places are:

- the Questions & risks page: the *Resolved* filter is renamed **Closed** and lists both kinds,
  and the counts don't change;
- the detail modal: "Acknowledged by Ana · Dec 28" plus the note;
- thread chips and the thread's status line;
- Home → Meetings and the outcome lists;
- meeting prep: "closed since last time" lists it as "acknowledged";
- the morning summary: the same as meeting prep;
- the MCP connector:
  - cards say `status: 'acknowledged'`;
  - `resolve_outcome` takes `as: 'mitigated' | 'acknowledged'` for a risk (default `mitigated`), with the same preview → apply → undo.

### What does not mark a risk acknowledged

Automatic closes stay **mitigated**:

- "This may close" (cross-meeting links);
- Decide and close;
- "Use as mitigation" in a thread;
- an action item marked done that resolves it.

All of these mean something was done about the risk. Acknowledged is always a person's choice.

## Data

No new status, so every existing `resolution_status: { $ne: 'resolved' }` query keeps working:

| Field | Value |
|---|---|
| `resolution_status` | `'resolved'` (as today) |
| `resolution_kind` | **new**: `'acknowledged'` for an acknowledged risk; missing or `null` means mitigated or answered (all existing data) |

- `setResolution(decision, status, user, note, { answeredBy, kind })` accepts `kind: 'acknowledged'`, only for `type: 'risk'`.
  Reopening clears it.
- `POST /api/questions-risks/:id/resolve` accepts `kind: 'acknowledged'`.
- `question_risk_resolved` in PostHog gains `kind` (`mitigated` | `acknowledged`): a type, no content.
- No migration: existing closed risks stay mitigated.

## Not in this

- A separate "Acknowledged risks" list or page: the Closed filter is enough for now.
- Turning a risk into an issue or incident: the action item prompt covers the follow-up.
- Changing the extraction to tell, at capture time, that a risk already happened. Possible later:
  the model could set `resolution_kind` when the transcript says it already happened.
  For now it's always a person's choice.

## Tests

- `setResolution` with `kind: 'acknowledged'`:
  - saves it for a risk and refuses it for a question;
  - reopening clears it.
- The route and the list:
  - an acknowledged risk leaves the open counts and shows under Closed with its kind;
  - another person's risk isn't found.
- MCP:
  - `resolve_outcome` with `as: 'acknowledged'` previews, applies and undoes;
  - a card shows `status: 'acknowledged'`.
- Automatic closes (links, decide, Use as mitigation) still save no `resolution_kind`.
- Every new text exists in EN and ES (`i18n.test.js`).

## Decisions (Dec 28, Cristian)

1. Chip color: **neutral grey**.
2. Still open: should the "Add an action item?" prompt show on every acknowledge, or only when the
   thread has no open action item? Proposed: the latter, which the build follows unless Cristian decides otherwise.
