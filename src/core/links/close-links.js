const { getDecisionsCollection, getDatabase } = require('../../config/database');
const { setResolution } = require('../decisions/questions-risks');
const { updateActionItem } = require('../actions/action-service');

/**
 * Closing what a decision may resolve (its `resolves`, see cross-meeting.js): a question
 * answered, a risk mitigated, an action item done; or, for `drops` (decide-and-close), a question
 * or risk closed as no longer applying and an action item cancelled. For `changes` (decisions
 * revisited, docs/specs/2026-12-decisions-revisited.md) the earlier decision is marked replaced
 * (`replaced_by`); `repeats` only informs ("Already decided on…") and never closes anything. Only when a person asks (Confirm on the
 * review card, or Close selected in the detail modal); undo reopens them.
 *
 * Every earlier item is checked against what the person can see: outcomes in their spaces,
 * action items in their spaces or owned by them. Anything else is skipped silently.
 */

/**
 * @typedef {Object} Access
 * @property {string[]} spaceIds - spaces the person can access
 * @property {string} userId
 */

function actions() {
  return getDatabase().collection('action_items');
}

/** The earlier items of `resolves` the viewer can see, keyed `${kind}:${id}` */
async function loadTargets(workspaceId, resolves, { spaceIds, userId }) {
  const decisionIds = resolves.filter(r => r.kind === 'decision').map(r => r.id).filter(Number.isInteger);
  const itemIds = resolves.filter(r => r.kind === 'action_item').map(r => r.id).filter(id => typeof id === 'string');
  const [outcomes, items] = await Promise.all([
    decisionIds.length ? getDecisionsCollection().find(
      { workspace_id: workspaceId, id: { $in: decisionIds }, space_id: { $in: spaceIds } },
      { projection: { _id: 0, id: 1, workspace_id: 1, type: 1, text: 1, source_details: 1, timestamp: 1, resolution_status: 1, owner_name: 1, replaced_by: 1 } }
    ).toArray() : [],
    itemIds.length ? actions().find(
      { workspace_id: workspaceId, item_id: { $in: itemIds }, $or: [{ space_id: { $in: spaceIds } }, { owner_ids: userId }] },
      { projection: { _id: 0, item_id: 1, text: 1, source: 1, created_at: 1, status: 1, owners: 1, due_date: 1 } }
    ).toArray() : []
  ]);
  const targets = new Map();
  outcomes.forEach(o => targets.set(`decision:${o.id}`, o));
  items.forEach(i => targets.set(`action_item:${i.item_id}`, i));
  return targets;
}

/**
 * Still worth showing: a question or risk not resolved, an action item not done or cancelled, an
 * earlier decision not replaced yet (`changes`); a repeated decision always (`repeats`)
 */
function isOpen(kind, target, relation) {
  if (relation === 'repeats') return true;
  if (relation === 'changes') return !target.replaced_by;
  return kind === 'decision' ? target.resolution_status !== 'resolved' : target.status === 'open';
}

/**
 * What these decisions may close, ready for the browser: only suggestions still open that
 * the viewer can see, with the earlier item's text, type, meeting, date and owners
 * @param {string} workspaceId
 * @param {Object[]} decisions - with `resolves`
 * @param {Access} access
 * @returns {Promise<Map<number, Object[]>>} decision id → [{ kind, id, relation, reason, type, text, meeting, date, owners, due_date }]
 */
async function describeLinks(workspaceId, decisions, access) {
  const withLinks = decisions.filter(d => Array.isArray(d.resolves) && d.resolves.some(r => r.status === 'suggested'));
  const result = new Map();
  if (withLinks.length === 0) return result;
  const targets = await loadTargets(workspaceId, withLinks.flatMap(d => d.resolves), access);
  for (const decision of withLinks) {
    const list = decision.resolves.filter(r => r.status === 'suggested').flatMap(r => {
      const target = targets.get(`${r.kind}:${r.id}`);
      if (!target || !isOpen(r.kind, target, r.relation)) return [];
      return [r.kind === 'decision'
        ? { kind: r.kind, id: r.id, relation: r.relation, reason: r.reason || null, type: target.type, text: target.text, meeting: target.source_details?.title || null, date: target.timestamp || null, owners: target.owner_name ? [target.owner_name] : [], due_date: null }
        : { kind: r.kind, id: r.id, relation: r.relation, reason: r.reason || null, type: 'action_item', text: target.text, meeting: target.source?.title || null, date: target.source?.occurred_at || target.created_at || null, owners: (target.owners || []).map(o => o.name).filter(Boolean), due_date: target.due_date || null }];
    });
    if (list.length) result.set(decision.id, list);
  }
  return result;
}

/**
 * Closes the chosen suggestions of a decision
 * @param {Object} decision - the stored decision (the caller checked the person may change it)
 * @param {unknown} chosen - [{ kind, id }] from the request; only entries of decision.resolves count
 * @param {{ user_id: string, name?: string|null }} user
 * @param {Access} access
 * @param {(key: string, vars?: Object) => string} t - in the person's language, for the note
 * @returns {Promise<{ kind: string, id: number|string }[]>} what was closed
 */
async function closeLinks(decision, chosen, user, access, t) {
  const resolves = Array.isArray(decision.resolves) ? decision.resolves : [];
  const wanted = (Array.isArray(chosen) ? chosen : []).filter(c => c && typeof c === 'object')
    .map(c => `${c.kind}:${c.id}`);
  // `repeats` only informs: nothing to close
  const picked = resolves.filter(r => r.status === 'suggested' && r.relation !== 'repeats' && wanted.includes(`${r.kind}:${r.id}`));
  if (picked.length === 0) return [];

  const targets = await loadTargets(decision.workspace_id, picked, access);
  const meeting = decision.source_details && decision.source_details.title;
  const vars = { text: decision.text, meeting: meeting || t('links.manual'), date: String(decision.timestamp || '').slice(0, 10) };
  const note = t('links.resolvedNote', vars);
  const droppedNote = t('links.droppedNote', vars);
  const closed = [];
  for (const entry of picked) {
    const target = targets.get(`${entry.kind}:${entry.id}`);
    if (!target || !isOpen(entry.kind, target, entry.relation)) continue;
    const drops = entry.relation === 'drops';
    if (entry.relation === 'changes') {
      if (target.type !== 'decision') continue;
      await getDecisionsCollection().updateOne(
        { workspace_id: decision.workspace_id, id: entry.id, replaced_by: null },
        { $set: { replaced_by: { id: decision.id, at: new Date(), by: user.user_id } } }
      );
    } else if (entry.kind === 'decision') {
      const result = await setResolution(target, 'resolved', user, drops ? droppedNote : note);
      if (result && 'error' in result) continue;
    } else {
      await updateActionItem(decision.workspace_id, entry.id, { status: drops ? 'cancelled' : 'done' });
    }
    closed.push({ kind: entry.kind, id: entry.id });
  }
  await markLinks(decision, closed, 'closed');
  return closed;
}

/**
 * Undo: reopens what closeLinks closed for this decision
 * @param {Object} decision
 * @param {unknown} items - [{ kind, id }]
 * @param {{ user_id: string, name?: string|null }} user
 * @param {Access} access
 * @returns {Promise<{ kind: string, id: number|string }[]>} what was reopened
 */
async function reopenLinks(decision, items, user, access) {
  const resolves = Array.isArray(decision.resolves) ? decision.resolves : [];
  const wanted = (Array.isArray(items) ? items : []).filter(c => c && typeof c === 'object').map(c => `${c.kind}:${c.id}`);
  const picked = resolves.filter(r => r.status === 'closed' && wanted.includes(`${r.kind}:${r.id}`));
  const targets = await loadTargets(decision.workspace_id, picked, access);
  const reopened = [];
  for (const entry of picked) {
    const target = targets.get(`${entry.kind}:${entry.id}`);
    if (!target) continue;
    if (entry.relation === 'changes') {
      await getDecisionsCollection().updateOne({ workspace_id: decision.workspace_id, id: entry.id, 'replaced_by.id': decision.id }, { $unset: { replaced_by: '' } });
    } else if (entry.kind === 'decision') await setResolution(target, 'open', user);
    else await updateActionItem(decision.workspace_id, entry.id, { status: 'open' });
    reopened.push({ kind: entry.kind, id: entry.id });
  }
  await markLinks(decision, reopened, 'suggested');
  return reopened;
}

/**
 * A decision's history across meetings, for its detail: the decision that replaced it, and the
 * later decisions that decided it again. Only what the viewer can see.
 * @param {Object} decision - the stored decision
 * @param {Access} access
 * @returns {Promise<{ replaced_by: Object|null, decided_again: Object[] }>}
 */
async function decisionHistory(decision, access) {
  const empty = { replaced_by: null, decided_again: [] };
  if (!decision || decision.type !== 'decision') return empty;
  const projection = { _id: 0, id: 1, text: 1, source_details: 1, timestamp: 1 };
  const replacedId = decision.replaced_by && Number.isInteger(decision.replaced_by.id) ? decision.replaced_by.id : null;
  const [replacer, repeats] = await Promise.all([
    replacedId ? getDecisionsCollection().findOne({ workspace_id: decision.workspace_id, id: replacedId, space_id: { $in: access.spaceIds } }, { projection }) : null,
    getDecisionsCollection().find({
      workspace_id: decision.workspace_id,
      space_id: { $in: access.spaceIds },
      resolves: { $elemMatch: { kind: 'decision', id: decision.id, relation: 'repeats' } }
    }, { projection }).sort({ timestamp: 1 }).limit(50).toArray()
  ]);
  const brief = row => ({ id: row.id, text: row.text, meeting: (row.source_details && row.source_details.title) || null, date: row.timestamp || null });
  return {
    replaced_by: replacer ? { ...brief(replacer), at: decision.replaced_by.at || null } : null,
    decided_again: repeats.map(brief)
  };
}

/** Sets the status of some entries of decision.resolves */
async function markLinks(decision, entries, status) {
  if (entries.length === 0) return;
  const keys = new Set(entries.map(e => `${e.kind}:${e.id}`));
  const resolves = decision.resolves.map(r => (keys.has(`${r.kind}:${r.id}`) ? { ...r, status } : r));
  await getDecisionsCollection().updateOne({ workspace_id: decision.workspace_id, id: decision.id }, { $set: { resolves } });
  decision.resolves = resolves;
}

module.exports = { describeLinks, closeLinks, reopenLinks, decisionHistory };
