const { getDatabase } = require('../../config/database');
const { meetingOutcomes } = require('./meetings');

/**
 * A meeting's summary for Slack (docs/specs/2026-12-slack-meeting-summary.md): what came out of one
 * of the person's meetings, never sensitive or dismissed items, and the Slack message built from it.
 * Sending lives in integrations/slack/summary.js.
 */

const MAX_PER_SECTION = 10;
const SECTIONS = ['decision', 'action_item', 'open_question', 'risk'];

/**
 * @typedef {Object} SummaryItem
 * @property {string} text
 * @property {string|null} [owner]
 * @property {string|null} [due_date]
 * @property {string|null} [state] - 'done' | 'answered' | 'mitigated' | 'acknowledged'
 *
 * @typedef {Object} MeetingSummary
 * @property {string} meeting_id
 * @property {string|null} title
 * @property {string|null} occurred_at
 * @property {number} pending - outcomes still waiting for review
 * @property {Record<string, SummaryItem[]>} sections - decision, action_item, open_question, risk
 * @property {Record<string, number>} counts
 * @property {number} total
 */

/** Closed question or risk → its state word key */
function closedState(outcome) {
  if (outcome.resolution_status !== 'resolved') return null;
  if (outcome.type === 'open_question') return 'answered';
  return outcome.resolution_kind === 'acknowledged' ? 'acknowledged' : 'mitigated';
}

/**
 * What one of the person's meetings left, ready to share: sensitive, dismissed and replaced items
 * left out. Null when the meeting isn't theirs.
 * @param {string} workspaceId
 * @param {string} userId - the meeting's owner
 * @param {string} meetingId - the ingestion's external_id
 * @returns {Promise<MeetingSummary|null>}
 */
async function meetingSummary(workspaceId, userId, meetingId) {
  if (typeof meetingId !== 'string' || !meetingId || meetingId.startsWith('manual:')) return null;
  const ingestion = await getDatabase().collection('ingestions').findOne(
    { workspace_id: workspaceId, user_id: userId, external_id: meetingId },
    { projection: { _id: 0, title: 1, occurred_at: 1, created_at: 1 } }
  );
  if (!ingestion) return null;
  const found = await meetingOutcomes(workspaceId, userId, meetingId);
  if (!found) return null;
  return buildSummary(meetingId, ingestion, found);
}

/**
 * Pure part of meetingSummary
 * @param {string} meetingId
 * @param {{ title?: string|null, occurred_at?: any, created_at?: any }} ingestion
 * @param {{ outcomes: any[], action_items: any[] }} found
 * @returns {MeetingSummary}
 */
function buildSummary(meetingId, ingestion, found) {
  /** @type {Record<string, SummaryItem[]>} */
  const sections = { decision: [], action_item: [], open_question: [], risk: [] };
  let pending = 0;
  for (const outcome of found.outcomes) {
    if (outcome.capture === 'ai' && !outcome.review_status) pending++;
    if (outcome.sensitive || outcome.review_status === 'dismissed') continue;
    if (outcome.type === 'decision') {
      if (outcome.replaced_by) continue;
      sections.decision.push({ text: outcome.text, owner: outcome.owner_name || null });
    } else if (outcome.type === 'open_question' || outcome.type === 'risk') {
      sections[outcome.type].push({ text: outcome.text, owner: outcome.owner_name || null, state: closedState(outcome) });
    }
  }
  for (const action of found.action_items) {
    if (action.sensitive || action.status === 'cancelled') continue;
    const owners = (action.owners || []).map(owner => owner && owner.name).filter(Boolean).join(', ');
    sections.action_item.push({ text: action.text, owner: owners || null, due_date: action.due_date || null, state: action.status === 'done' ? 'done' : null });
  }
  /** @type {Record<string, number>} */
  const counts = {};
  for (const type of SECTIONS) counts[type] = sections[type].length;
  const occurred = ingestion.occurred_at || ingestion.created_at || null;
  return {
    meeting_id: meetingId,
    title: ingestion.title || null,
    occurred_at: occurred ? new Date(occurred).toISOString() : null,
    pending,
    sections,
    counts,
    total: SECTIONS.reduce((sum, type) => sum + counts[type], 0)
  };
}

/**
 * Text as Slack mrkdwn shows it, with no mentions, links or formatting from the content
 * @param {unknown} value
 * @returns {string}
 */
function escapeMrkdwn(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[*_~`]/g, char => `\u200b${char}\u200b`)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The Slack message (Block Kit) for a summary, in the person's language
 * @param {MeetingSummary} summary
 * @param {Object} options
 * @param {(key: string, vars?: Object) => string} options.t - translate in the person's language
 * @param {string} options.link - the meeting in Corteza
 * @param {string|null} [options.sharedBy] - the person's name
 * @param {string} [options.locale]
 * @returns {{ text: string, blocks: Object[] }}
 */
function slackMessage(summary, { t, link, sharedBy = null, locale = 'en' }) {
  const date = summary.occurred_at
    ? new Date(summary.occurred_at).toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
    : '';
  const title = summary.title || t('slackSummary.untitled');
  const heading = [title, date].filter(Boolean).join(' · ');
  /** @type {Object[]} */
  const blocks = [{ type: 'header', text: { type: 'plain_text', text: heading.slice(0, 150), emoji: false } }];
  for (const type of SECTIONS) {
    const items = summary.sections[type];
    if (!items.length) continue;
    const lines = items.slice(0, MAX_PER_SECTION).map(item => {
      const parts = [escapeMrkdwn(item.text)];
      if (item.owner) parts.push(escapeMrkdwn(item.owner));
      if (type === 'action_item') parts.push(item.due_date ? escapeMrkdwn(item.due_date) : t('slackSummary.noDate'));
      if (item.state) parts.push(`_${t(`slackSummary.state.${item.state}`)}_`);
      return `• ${parts.join(' · ')}`;
    });
    if (items.length > MAX_PER_SECTION) lines.push(`_${t('slackSummary.more', { count: items.length - MAX_PER_SECTION })}_`);
    // A section's text is capped at 3000 characters by Slack
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*${t(`slackSummary.section.${type}`)}*\n${lines.join('\n')}`.slice(0, 2990) } });
  }
  blocks.push({
    type: 'actions',
    elements: [{ type: 'button', text: { type: 'plain_text', text: t('slackSummary.open') }, url: link }]
  });
  blocks.push({
    type: 'context',
    elements: [{ type: 'mrkdwn', text: sharedBy ? t('slackSummary.sharedBy', { name: escapeMrkdwn(sharedBy) }) : t('slackSummary.sharedFromCorteza') }]
  });
  return { text: t('slackSummary.fallback', { title: escapeMrkdwn(title) }), blocks };
}

module.exports = { meetingSummary, buildSummary, slackMessage, escapeMrkdwn, MAX_PER_SECTION, SECTIONS };
