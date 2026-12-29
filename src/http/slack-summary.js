const crypto = require('crypto');
const express = require('express');
const { apiRateLimiter } = require('../middleware/auth');
const config = require('../config/environment');
const slackSummary = require('../integrations/slack/summary');
const { track } = require('../integrations/posthog/client');

/**
 * Meeting summaries in Slack (docs/specs/2026-12-slack-meeting-summary.md, logic in
 * integrations/slack/summary.js):
 *
 *   GET    /integrations/slack/summary/connect    → Slack's consent screen (incoming-webhook only; Slack picks the channel)
 *   GET    /integrations/slack/summary/callback   ← Slack; saves the webhook, back to Settings
 *   GET    /api/integrations/slack/summary        { available, connected, channel, team_name, broken }
 *   POST   /api/integrations/slack/summary/test   sends a short test message
 *   DELETE /api/integrations/slack/summary        disconnects (deletes the webhook)
 *   POST   /api/meetings/slack-summary            { meeting_id } sends (again) one of the person's meetings
 */
const router = express.Router();
const CALLBACK_PATH = '/integrations/slack/summary/callback';
const STATE_TTL_MS = 10 * 60 * 1000;
/** Slack's API; tests point it at a local fake */
let slackApi = 'https://slack.com/api';

function requireSession(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ success: false, error: 'Authentication required' });
  next();
}

function settingsRedirect(res, params) {
  return res.redirect(`/settings?${new URLSearchParams(params)}#integrations`);
}

router.get('/integrations/slack/summary/connect', apiRateLimiter, (req, res) => {
  if (!req.session?.user) return res.redirect('/auth/login?return=%2Fsettings');
  if (!slackSummary.isAvailable()) return settingsRedirect(res, { slack_summary: 'unavailable' });
  const state = crypto.randomBytes(24).toString('hex');
  req.session.slackSummaryConnect = { state, started_at: Date.now() };
  req.session.save(error => {
    if (error) return settingsRedirect(res, { slack_summary: 'failed' });
    const params = new URLSearchParams({
      client_id: config.slack.clientId,
      scope: 'incoming-webhook',
      redirect_uri: `${config.app.baseUrl}${CALLBACK_PATH}`,
      state
    });
    res.redirect(`https://slack.com/oauth/v2/authorize?${params}`);
  });
});

router.get(CALLBACK_PATH, apiRateLimiter, async (req, res) => {
  const pending = req.session?.slackSummaryConnect;
  if (req.session) delete req.session.slackSummaryConnect;
  if (!req.session?.user) return res.redirect('/auth/login?return=%2Fsettings');
  if (req.query.error) return settingsRedirect(res, { slack_summary: req.query.error === 'access_denied' ? 'cancelled' : 'failed' });
  if (!pending || typeof req.query.state !== 'string' || req.query.state !== pending.state || Date.now() - pending.started_at > STATE_TTL_MS) {
    return settingsRedirect(res, { slack_summary: 'expired' });
  }
  if (typeof req.query.code !== 'string' || !req.query.code) return settingsRedirect(res, { slack_summary: 'failed' });
  try {
    const response = await fetch(`${slackApi}/oauth.v2.access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.slack.clientId,
        client_secret: config.slack.clientSecret,
        code: req.query.code,
        redirect_uri: `${config.app.baseUrl}${CALLBACK_PATH}`
      }),
      signal: AbortSignal.timeout(10000)
    });
    const data = /** @type {any} */ (await response.json().catch(() => ({})));
    const hook = data && data.ok && data.incoming_webhook;
    if (!hook || typeof hook.url !== 'string' || !hook.url.startsWith(slackSummary.WEBHOOK_PREFIX)) {
      console.warn(`⚠️ Slack summary connect failed: ${(data && data.error) || 'no webhook'}`);
      return settingsRedirect(res, { slack_summary: 'failed' });
    }
    const { workspace_id, user_id } = req.session.user;
    await slackSummary.saveConnection(workspace_id, user_id, {
      url: hook.url, channel: typeof hook.channel === 'string' ? hook.channel : null, team_name: data.team && typeof data.team.name === 'string' ? data.team.name : null
    });
    console.log(`💬 Slack summaries connected for ${user_id} in ${workspace_id}`);
    track('slack_summary_connected', {}, user_id);
    settingsRedirect(res, { slack_summary: 'connected' });
  } catch (error) {
    console.error('❌ Slack summary connect failed:', /** @type {Error} */ (error).message);
    settingsRedirect(res, { slack_summary: 'failed' });
  }
});

router.get('/api/integrations/slack/summary', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    const connection = await slackSummary.getConnection(workspace_id, user_id);
    res.json({
      success: true,
      available: slackSummary.isAvailable(),
      connected: Boolean(connection),
      channel: connection ? connection.channel : null,
      team_name: connection ? connection.team_name : null,
      broken: Boolean(connection && connection.broken)
    });
  } catch (error) {
    console.error('❌ Failed to load the Slack summary connection:', /** @type {Error} */ (error).message);
    res.status(500).json({ success: false, error: 'Failed to load' });
  }
});

router.post('/api/integrations/slack/summary/test', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    const result = await slackSummary.sendTest(workspace_id, user_id);
    if (!result.ok) return res.status(result.error === 'not_connected' ? 404 : 502).json({ success: false, error: result.error });
    res.json({ success: true });
  } catch (error) {
    console.error('❌ Slack test message failed:', /** @type {Error} */ (error).message);
    res.status(500).json({ success: false, error: 'failed' });
  }
});

router.delete('/api/integrations/slack/summary', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    const removed = await slackSummary.deleteConnection(workspace_id, user_id);
    if (removed) track('slack_summary_disconnected', {}, user_id);
    res.json({ success: true });
  } catch (error) {
    console.error('❌ Slack summary disconnect failed:', /** @type {Error} */ (error).message);
    res.status(500).json({ success: false, error: 'Failed to disconnect' });
  }
});

router.post('/api/meetings/slack-summary', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    const meetingId = req.body && typeof req.body.meeting_id === 'string' ? req.body.meeting_id : '';
    if (!meetingId || meetingId.length > 300) return res.status(400).json({ success: false, error: 'meeting_id is required' });
    const result = await slackSummary.sendMeetingSummary(workspace_id, user_id, meetingId, { trigger: 'manual' });
    if (!result.ok) {
      const status = { not_connected: 409, not_found: 404, nothing_to_share: 409, broken: 502, failed: 502 }[result.error] || 500;
      return res.status(status).json({ success: false, error: result.error });
    }
    res.json({ success: true, channel: result.channel || null });
  } catch (error) {
    console.error('❌ Slack summary send failed:', /** @type {Error} */ (error).message);
    res.status(500).json({ success: false, error: 'failed' });
  }
});

/** Tests only */
/** @type {any} */ (router).setSlackApi = url => { slackApi = url; };

module.exports = router;
