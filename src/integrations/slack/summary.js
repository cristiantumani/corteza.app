const { getDatabase } = require('../../config/database');
const config = require('../../config/environment');
const { encrypt, decrypt } = require('../../utils/encryption');
const { meetingSummary, slackMessage } = require('../../core/meetings/meeting-summary');
const { reviewEvents } = require('../../core/decisions/review-service');
const { translate } = require('../../core/i18n/i18n');
const { getEmailLanguage } = require('../../core/users/language');
const { track } = require('../posthog/client');
const { reportError } = require('../sentry/client');

/**
 * Meeting summary to Slack (docs/specs/2026-12-slack-meeting-summary.md).
 *
 * Each person connects one channel (Slack OAuth v2, `incoming-webhook` scope only; Slack shows its
 * own channel picker). When they finish reviewing one of their meetings, its summary is posted
 * there once. The webhook URL is stored encrypted and never logged.
 *
 *   slack_summary_connections: { workspace_id, user_id, webhook_url_enc, channel, team_name, connected_at, broken_at }
 *   ingestions: + slack_summary_sent_at, slack_summary_channel
 */

const WEBHOOK_PREFIX = 'https://hooks.slack.com/';
/** Answers that mean the webhook no longer works: reconnect */
const BROKEN_ANSWERS = ['invalid_token', 'channel_not_found', 'channel_is_archived', 'no_service', 'no_service_id', 'no_team', 'team_disabled', 'action_prohibited', 'no_active_hooks'];

const connections = () => getDatabase().collection('slack_summary_connections');
const ingestions = () => getDatabase().collection('ingestions');

/** Settings shows the card only when the Slack app's OAuth credentials are set */
function isAvailable() {
  return Boolean(config.slack && config.slack.clientId && config.slack.clientSecret);
}

/**
 * The person's connection, without the webhook
 * @param {string} workspaceId
 * @param {string} userId
 * @returns {Promise<{ channel: string|null, team_name: string|null, connected_at: Date, broken: boolean }|null>}
 */
async function getConnection(workspaceId, userId) {
  const row = await connections().findOne({ workspace_id: workspaceId, user_id: userId }, { projection: { _id: 0, channel: 1, team_name: 1, connected_at: 1, broken_at: 1 } });
  if (!row) return null;
  return { channel: row.channel || null, team_name: row.team_name || null, connected_at: row.connected_at, broken: Boolean(row.broken_at) };
}

/**
 * Saves what Slack returned (replaces an earlier channel)
 * @param {string} workspaceId
 * @param {string} userId
 * @param {{ url: string, channel?: string|null, team_name?: string|null }} hook
 * @param {{ allowAnyUrl?: boolean }} [options] - tests only: a local fake Slack
 */
async function saveConnection(workspaceId, userId, { url, channel = null, team_name = null }, { allowAnyUrl = false } = {}) {
  if (typeof url !== 'string' || (!allowAnyUrl && !url.startsWith(WEBHOOK_PREFIX))) throw new Error('Not a Slack webhook URL');
  await connections().updateOne(
    { workspace_id: workspaceId, user_id: userId },
    { $set: { webhook_url_enc: encrypt(url), channel: typeof channel === 'string' ? channel.slice(0, 100) : null, team_name: typeof team_name === 'string' ? team_name.slice(0, 100) : null, connected_at: new Date(), broken_at: null } },
    { upsert: true }
  );
}

/** @param {string} workspaceId @param {string} userId @returns {Promise<boolean>} */
async function deleteConnection(workspaceId, userId) {
  const result = await connections().deleteOne({ workspace_id: workspaceId, user_id: userId });
  return result.deletedCount > 0;
}

/**
 * Posts a message to a webhook. Retries once on a network error or a 5xx.
 * @param {string} url
 * @param {Object} message
 * @returns {Promise<{ ok: boolean, broken?: boolean, reason?: string }>}
 */
async function postToWebhook(url, message) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message), signal: AbortSignal.timeout(10000) });
      if (response.ok) return { ok: true };
      const answer = (await response.text().catch(() => '')).trim().slice(0, 60);
      if (response.status === 404 || response.status === 410 || BROKEN_ANSWERS.includes(answer)) return { ok: false, broken: true, reason: answer || String(response.status) };
      if (response.status < 500) return { ok: false, reason: answer || String(response.status) };
      if (attempt === 1) return { ok: false, reason: String(response.status) };
    } catch (error) {
      if (attempt === 1) return { ok: false, reason: /** @type {Error} */ (error).name === 'TimeoutError' ? 'timeout' : 'network' };
    }
  }
  return { ok: false, reason: 'unknown' };
}

/** @param {string} workspaceId @param {string} userId @returns {Promise<string|null>} */
async function webhookOf(workspaceId, userId) {
  const row = await connections().findOne({ workspace_id: workspaceId, user_id: userId, broken_at: null }, { projection: { _id: 0, webhook_url_enc: 1 } });
  if (!row || !row.webhook_url_enc) return null;
  try {
    return decrypt(row.webhook_url_enc);
  } catch {
    return null;
  }
}

async function markBroken(workspaceId, userId) {
  await connections().updateOne({ workspace_id: workspaceId, user_id: userId }, { $set: { broken_at: new Date() } });
}

/** @param {string} workspaceId @param {string} userId */
async function personOf(workspaceId, userId) {
  const [language, member] = await Promise.all([
    getEmailLanguage(workspaceId, userId),
    getDatabase().collection('workspace_members').findOne({ workspace_id: workspaceId, user_id: userId }, { projection: { _id: 0, user_name: 1 } })
  ]);
  return { language, name: (member && member.user_name) || null, t: (key, vars) => translate(language, key, vars) };
}

/**
 * Posts one of the person's meetings to their channel
 * @param {string} workspaceId
 * @param {string} userId - the meeting's owner
 * @param {string} meetingId
 * @param {{ trigger?: 'review'|'manual', claimed?: boolean }} [options] - claimed: the caller already set slack_summary_sent_at
 * @returns {Promise<{ ok: boolean, error?: string, channel?: string|null }>}
 */
async function sendMeetingSummary(workspaceId, userId, meetingId, { trigger = 'manual', claimed = false } = {}) {
  const url = await webhookOf(workspaceId, userId);
  const release = () => (claimed ? ingestions().updateOne({ workspace_id: workspaceId, user_id: userId, external_id: meetingId }, { $set: { slack_summary_sent_at: null } }) : null);
  if (!url) { await release(); return { ok: false, error: 'not_connected' }; }
  const summary = await meetingSummary(workspaceId, userId, meetingId);
  if (!summary) { await release(); return { ok: false, error: 'not_found' }; }
  if (!summary.total) { await release(); return { ok: false, error: 'nothing_to_share' }; }
  const person = await personOf(workspaceId, userId);
  const link = `${config.app.baseUrl}/dashboard?tab=meetings&meeting=${encodeURIComponent(meetingId)}`;
  const message = slackMessage(summary, { t: person.t, link, sharedBy: person.name, locale: person.language });
  const result = await postToWebhook(url, message);
  if (!result.ok) {
    await release();
    if (result.broken) await markBroken(workspaceId, userId);
    console.warn(`⚠️ Slack summary not sent for ${userId} in ${workspaceId}: ${result.reason}`);
    track('slack_summary_failed', { reason: result.broken ? 'broken' : result.reason, trigger }, userId);
    return { ok: false, error: result.broken ? 'broken' : 'failed' };
  }
  const connection = await getConnection(workspaceId, userId);
  const channel = connection ? connection.channel : null;
  await ingestions().updateOne({ workspace_id: workspaceId, user_id: userId, external_id: meetingId }, { $set: { slack_summary_sent_at: new Date(), slack_summary_channel: channel } });
  console.log(`💬 Slack summary sent for ${userId} in ${workspaceId} (${summary.total} items, ${trigger})`);
  track('slack_summary_sent', { trigger, ...summary.counts }, userId);
  return { ok: true, channel };
}

/**
 * After a review: the meeting's owner just reviewed its last pending outcome → send it once
 * @param {{ workspace_id: string, external_id: string|null, reviewer_id: string }} event
 * @returns {Promise<boolean>} whether a summary went out
 */
async function onReviewed({ workspace_id: workspaceId, external_id: meetingId, reviewer_id: userId }) {
  if (!meetingId || !isAvailable()) return false;
  if (!(await webhookOf(workspaceId, userId))) return false;
  const summary = await meetingSummary(workspaceId, userId, meetingId);
  if (!summary || summary.pending > 0 || !summary.total) return false;
  // Claim the meeting first, so two reviews finishing together send one summary
  const claim = await ingestions().updateOne(
    { workspace_id: workspaceId, user_id: userId, external_id: meetingId, slack_summary_sent_at: null },
    { $set: { slack_summary_sent_at: new Date() } }
  );
  if (!claim.modifiedCount) return false;
  const result = await sendMeetingSummary(workspaceId, userId, meetingId, { trigger: 'review', claimed: true });
  return result.ok;
}

/** In-flight sends, so tests can wait for them */
const inFlight = new Set();

reviewEvents.on('reviewed', event => {
  const work = onReviewed(event).catch(error => {
    reportError(error, { job: 'slack-summary', workspace_id: event.workspace_id });
  }).finally(() => inFlight.delete(work));
  inFlight.add(work);
});

/** Tests: wait for background sends started by reviews */
function settle() {
  return Promise.all([...inFlight]);
}

/**
 * Sends a short test message to the person's channel
 * @param {string} workspaceId
 * @param {string} userId
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
async function sendTest(workspaceId, userId) {
  const url = await webhookOf(workspaceId, userId);
  if (!url) return { ok: false, error: 'not_connected' };
  const person = await personOf(workspaceId, userId);
  const result = await postToWebhook(url, { text: person.t('slackSummary.test') });
  if (!result.ok && result.broken) await markBroken(workspaceId, userId);
  return result.ok ? { ok: true } : { ok: false, error: result.broken ? 'broken' : 'failed' };
}

module.exports = {
  isAvailable, getConnection, saveConnection, deleteConnection, sendMeetingSummary, sendTest, onReviewed, postToWebhook, settle, WEBHOOK_PREFIX
};
