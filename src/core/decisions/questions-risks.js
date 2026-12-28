const { getDecisionsCollection, getDatabase } = require('../../config/database');

/**
 * Open questions and risks: the outcomes that need a follow-up (an answer, or a way to
 * mitigate them). They're decisions with `type: 'open_question'` or `'risk'`; this adds a
 * lifecycle on top:
 *
 *   resolution_status: 'open' (also when missing) | 'resolved'
 *   resolution_note: how it was answered or mitigated (optional, at most 1000 characters)
 *   resolution_kind: 'acknowledged' for a risk that already happened or can't be avoided: closed and
 *     kept on record, never shown as mitigated; missing or null means answered / mitigated
 *   resolved_by: { user_id, name }, resolved_at
 *   answered_by: the decision that answered it, when "Use as answer" closed it (core/topics/thread-edits)
 *
 * "Resolved" reads "Answered" for a question and "Mitigated" for a risk in the UI.
 * Visibility follows spaces, like every outcome: the caller passes the spaces the viewer
 * can access.
 */

const TYPES = ['open_question', 'risk'];
const STATUSES = ['open', 'resolved'];
/** How a risk is closed: mitigated (stored as null) or acknowledged (it happened / can't be avoided) */
const KINDS = ['mitigated', 'acknowledged'];
const MAX_NOTE = 1000;
const LIST_LIMIT = 300;

/** Fields the page needs (never the embedding) */
const PROJECTION = {
  _id: 0, id: 1, type: 1, text: 1, rationale: 1, evidence_quote: 1, owner_name: 1, space_id: 1, space_name: 1,
  source_details: 1, timestamp: 1, capture: 1, review_status: 1, creator: 1, raised_by: 1, user_id: 1,
  resolution_status: 1, resolution_kind: 1, resolution_note: 1, resolved_by: 1, resolved_at: 1, answered_by: 1, topic_id: 1, topic: 1, sensitive: 1, changed_via: 1
};

/**
 * Lists open questions and risks, newest first
 * @param {string} workspaceId
 * @param {Object} filters
 * @param {string[]} filters.spaceIds - spaces the viewer can access
 * @param {'open_question'|'risk'|'all'} [filters.type='all']
 * @param {'open'|'resolved'|'all'} [filters.status='open']
 * @param {string|null} [filters.topicId] - only this thread (core/topics)
 * @returns {Promise<{ items: Object[], counts: { open_question: number, risk: number } }>}
 *   counts: open ones by type, whatever the filters (for the tabs)
 */
async function listQuestionsAndRisks(workspaceId, { spaceIds, type = 'all', status = 'open', topicId = null }) {
  const base = { workspace_id: workspaceId, space_id: { $in: spaceIds || [] } };
  /** @type {Record<string, any>} */
  const query = { ...base, type: TYPES.includes(type) ? type : { $in: TYPES } };
  if (status === 'open') query.resolution_status = { $ne: 'resolved' };
  if (status === 'resolved') query.resolution_status = 'resolved';
  if (topicId) query.topic_id = topicId;

  const [items, openCounts] = await Promise.all([
    getDecisionsCollection().find(query, { projection: PROJECTION }).sort({ timestamp: -1, id: -1 }).limit(LIST_LIMIT).toArray(),
    getDecisionsCollection().aggregate([
      { $match: { ...base, type: { $in: TYPES }, resolution_status: { $ne: 'resolved' } } },
      { $group: { _id: '$type', count: { $sum: 1 } } }
    ]).toArray()
  ]);
  const counts = { open_question: 0, risk: 0 };
  for (const row of openCounts) counts[row._id] = row.count;
  return { items: items.map(item => ({ ...item, resolution_status: item.resolution_status || 'open' })), counts };
}

/**
 * Marks a question answered or a risk mitigated, or reopens it
 * @param {Object} decision - the stored outcome (the caller checked access)
 * @param {'resolved'|'open'} status
 * @param {{ user_id: string, name?: string|null }} user
 * @param {unknown} [note] - how it was answered or mitigated
 * @param {{ answeredBy?: number|null, kind?: unknown }} [options] - the decision that answered it;
 *   kind 'acknowledged' closes a risk as happened / can't be avoided (risks only)
 * @returns {Promise<Object|{ error: string }>} the updated fields
 */
async function setResolution(decision, status, user, note, { answeredBy = null, kind = null } = {}) {
  if (!TYPES.includes(decision.type)) return { error: 'Only open questions and risks can be resolved' };
  if (!STATUSES.includes(status)) return { error: 'Invalid status' };
  if (kind !== null && kind !== undefined && !KINDS.includes(/** @type {string} */ (kind))) return { error: 'Invalid kind' };
  const acknowledged = status === 'resolved' && kind === 'acknowledged';
  if (acknowledged && decision.type !== 'risk') return { error: 'Only risks can be acknowledged' };
  const fields = status === 'resolved'
    ? {
      resolution_status: 'resolved',
      resolution_kind: acknowledged ? 'acknowledged' : null,
      resolution_note: typeof note === 'string' && note.trim() ? note.trim().slice(0, MAX_NOTE) : null,
      resolved_by: { user_id: user.user_id, name: user.name || null },
      resolved_at: new Date(),
      answered_by: typeof answeredBy === 'number' ? answeredBy : null
    }
    : { resolution_status: 'open', resolution_kind: null, resolution_note: null, resolved_by: null, resolved_at: null, answered_by: null };
  await getDecisionsCollection().updateOne({ workspace_id: decision.workspace_id, id: decision.id }, { $set: fields });
  return fields;
}

/**
 * Whether a question or risk already has an open action item: linked to it, or in its thread,
 * among the ones the person can see (their spaces, or owned)
 * @param {{ workspace_id: string, id: number, topic_id?: string|null }} decision
 * @param {{ spaceIds: string[], userId: string }} access
 * @returns {Promise<boolean>}
 */
async function hasOpenNextStep(decision, { spaceIds, userId }) {
  /** @type {Object[]} */
  const link = [{ decision_id: decision.id }];
  if (typeof decision.topic_id === 'string' && decision.topic_id) link.push({ topic_id: decision.topic_id });
  const found = await getDatabase().collection('action_items').findOne({
    workspace_id: decision.workspace_id,
    status: 'open',
    $and: [{ $or: link }, { $or: [{ space_id: { $in: spaceIds || [] } }, { owner_ids: userId }] }]
  }, { projection: { _id: 1 } });
  return Boolean(found);
}

module.exports = { listQuestionsAndRisks, setResolution, hasOpenNextStep, TYPES, STATUSES, KINDS, MAX_NOTE };
