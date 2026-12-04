const fs = require('fs');
const path = require('path');
const express = require('express');
const { localizedPage } = require('../../core/i18n/i18n');
const { listRecentForUser } = require('../../ingestion/pipeline');
const { apiRateLimiter } = require('../../middleware/auth');
const { canCreateInSpace } = require('../../services/permissions');
const google = require('./oauth');
const connections = require('./connections');
const { LANGUAGE_CODES } = require('../../core/language/detect');
const { track } = require('../posthog/client');

/**
 * "Connect Google Meet" routes
 *
 *   GET  /integrations/google/connect       what each permission is for (shown before Google's consent screen,
 *                                           as Google's verification requires), then ?continue=1 starts consent
 *                                           (Meet + Drive-Meet scopes, optional calendar, offline access)
 *                                           ?tasks=1 (from Settings → "My action items in Google Calendar") also asks
 *                                           for Google Tasks, and turns the sync on when granted (core/actions/google-tasks-sync).
 *                                           Reconnecting after a lost connection asks for Tasks again when the sync was on.
 *   GET  /integrations/google/callback      Google redirects back here
 *   GET  /api/integrations/google           connection status for the signed-in user (+ active_import: a running import, or null)
 *   PUT  /api/integrations/google/settings  { space_id, skip_one_on_one, exclude_keywords }
 *   POST /api/integrations/google/sync      check for new meetings now
 *   POST /api/integrations/google/disconnect
 *   PUT  /api/integrations/google/tasks-sync { enabled }: on with the Tasks permission → first sync now;
 *                                           without it → { needs_consent: true, url }; off stops the sync both ways
 *
 * Import past meetings (src/ingestion/meet-import.js):
 *   GET  /api/integrations/google/meetings?from=YYYY-MM-DD&to=YYYY-MM-DD
 *   POST /api/integrations/google/imports    { meeting_ids: [...], space_id }
 *   GET  /api/integrations/google/imports/:id
 */
const router = express.Router();

function settingsRedirect(res, params) {
  return res.redirect(`/settings?${new URLSearchParams(params)}#integrations`);
}

/** The first sync after turning it on, without making the person wait (failures show in Settings) */
function syncTasksSoon(workspaceId, userId) {
  const { syncPerson } = require('../../core/actions/google-tasks-sync');
  connections.getConnection(workspaceId, userId)
    .then(connection => syncPerson(connection))
    .catch(error => {
      console.error(`❌ First Google Tasks sync failed for ${userId} in ${workspaceId}:`, error.message);
      require('../sentry/client').reportError(error, { job: 'google_tasks_sync', workspace_id: workspaceId });
    });
}

function requireSession(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ success: false, error: 'Authentication required' });
  next();
}

// What Corteza does with each permission, before Google asks for them (every "Connect" link lands here)
const disclosurePage = localizedPage(fs.readFileSync(path.join(__dirname, '../../views/google-connect.html'), 'utf8'));

/**
 * Whether reconnecting should ask for Google Tasks again: the person had "My action items in Google
 * Calendar" on when the connection was lost, so one Reconnect brings everything back. (A manual
 * Disconnect deletes the connection, so nothing is restored after it.)
 * @param {{ workspace_id: string, user_id: string }} user
 * @returns {Promise<boolean>}
 */
async function hadTasksSync(user) {
  try {
    const existing = await connections.getConnection(user.workspace_id, user.user_id);
    return Boolean(existing && existing.tasks_sync);
  } catch (error) {
    console.warn('⚠️  Could not check the previous Google connection:', error.message);
    return false;
  }
}

router.get('/integrations/google/connect', async (req, res) => {
  if (!req.session?.user) return res.redirect('/auth/login?return=%2Fsettings');
  if (!google.isGoogleConfigured()) return settingsRedirect(res, { google_error: 'Google is not configured on this server.' });
  const asked = req.query.tasks === '1';
  const restoring = !asked && await hadTasksSync(req.session.user);
  const tasks = asked || restoring;
  if (req.query.continue !== '1') {
    const page = disclosurePage(req);
    // A reconnect works out `restoring` again on continue, so only an explicit ask carries tasks=1
    return res.type('html').send(asked ? page.replace('/integrations/google/connect?continue=1"', '/integrations/google/connect?continue=1&amp;tasks=1"') : page);
  }

  const state = google.randomToken();
  const nonce = google.randomToken();
  req.session.googleConnect = { state, nonce, started_at: Date.now(), tasks, restoring };
  req.session.save(err => {
    if (err) return settingsRedirect(res, { google_error: 'Could not start. Please try again.' });
    res.redirect(connections.buildConnectUrl({ state, nonce, loginHint: req.session.user.email, extraScopes: tasks ? [connections.TASKS_SCOPE] : [] }));
  });
});

router.get('/integrations/google/callback', async (req, res) => {
  const pending = req.session?.googleConnect;
  if (req.session) delete req.session.googleConnect;

  if (!req.session?.user) return res.redirect('/auth/login?return=%2Fsettings');
  if (req.query.error) {
    return settingsRedirect(res, { google_error: req.query.error === 'access_denied' ? 'Connection was cancelled.' : 'Google connection failed.' });
  }
  if (!pending || req.query.state !== pending.state || Date.now() - pending.started_at > 10 * 60 * 1000) {
    return settingsRedirect(res, { google_error: 'The connection request expired. Please try again.' });
  }

  try {
    const { refreshToken, email, grantedScopes } = await connections.exchangeConnectCode({ code: req.query.code, nonce: pending.nonce });
    const user = req.session.user;

    if (user.email && email !== user.email.toLowerCase()) {
      return settingsRedirect(res, { google_error: `Connect the same Google account you signed in with (${user.email}).` });
    }
    const missing = connections.missingScopes(grantedScopes);
    if (missing.length > 0) {
      return settingsRedirect(res, { google_error: 'Corteza needs access to your Meet transcripts and notes. Please allow all requested permissions.' });
    }
    if (!refreshToken) {
      return settingsRedirect(res, { google_error: 'Google did not grant offline access. Please try again.' });
    }

    await connections.saveConnection({
      workspaceId: user.workspace_id,
      userId: user.user_id,
      userName: user.user_name,
      email,
      refreshToken,
      grantedScopes
    });
    track('google_meet_connected', { granted_scope_count: grantedScopes.length });
    if (pending.tasks && pending.restoring) {
      // Reconnecting after a lost connection: the sync comes back with it, or stays off if Tasks was unticked
      const granted = grantedScopes.includes(connections.TASKS_SCOPE);
      if (granted) syncTasksSoon(user.workspace_id, user.user_id);
      else await connections.setTasksSync(user.workspace_id, user.user_id, false);
      track('google_tasks_sync_restored', { granted });
      return settingsRedirect(res, { google: 'connected' });
    }
    if (pending.tasks) {
      // Asked from "My action items in Google Calendar": on only if Google granted Tasks
      if (!grantedScopes.includes(connections.TASKS_SCOPE)) return settingsRedirect(res, { google_error: 'Google Tasks wasn’t allowed, so your action items stay in Corteza.' });
      await connections.setTasksSync(user.workspace_id, user.user_id, true);
      track('google_tasks_sync_enabled', {});
      syncTasksSoon(user.workspace_id, user.user_id);
      return settingsRedirect(res, { google: 'tasks_on' });
    }
    settingsRedirect(res, { google: 'connected' });
  } catch (error) {
    console.error('❌ Google Meet connect failed:', error.message);
    settingsRedirect(res, { google_error: 'Google connection failed. Please try again.' });
  }
});

router.get('/api/integrations/google', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    const connection = await connections.getConnection(workspace_id, user_id);
    if (!connection) {
      return res.json({ success: true, configured: google.isGoogleConfigured(), connected: false });
    }

    // Only this person's meetings: colleagues' meeting titles are private
    const recent = await listRecentForUser(workspace_id, user_id, 'google_meet');
    const health = await require('../../ingestion/pipeline').captureHealth(workspace_id, user_id, 'google_meet');

    const { getActiveImport, maxDaysBack } = require('../../ingestion/meet-import');
    const activeImport = await getActiveImport(workspace_id, user_id);

    res.json({
      success: true,
      configured: google.isGoogleConfigured(),
      connected: true,
      active_import: activeImport, // an "Import past meetings" job still running, or null
      import_max_days: maxDaysBack(), // how far back "Import past meetings" reaches
      status: connection.status,
      needs_reconsent: connections.needsReconsent(connection),
      calendar_connected: connections.hasCalendar(connection), // optional: meeting prep in the morning summary
      tasks_sync: { // optional: my action items in Google Calendar (core/actions/google-tasks-sync)
        enabled: Boolean(connection.tasks_sync) && connections.hasTasks(connection),
        count: connection.tasks_count || 0,
        synced_at: connection.tasks_synced_at || null,
        error: connection.tasks_last_error || null
      },
      google_email: connection.google_email,
      connected_at: connection.connected_at,
      last_polled_at: connection.last_polled_at,
      last_error: connection.last_error,
      meetings_processed: connection.meetings_processed || 0,
      decisions_captured: connection.decisions_captured || 0,
      outcomes_by_type: connection.outcomes_by_type || null,
      settings: connection.settings,
      recent_meetings: recent,
      health // the status line: last meeting read, meetings that failed for good today
    });
  } catch (error) {
    console.error('❌ Failed to load Google connection:', error);
    res.status(500).json({ success: false, error: 'Failed to load Google connection' });
  }
});

router.put('/api/integrations/google/settings', apiRateLimiter, express.json(), requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    if (!await connections.getConnection(workspace_id, user_id)) {
      return res.status(404).json({ success: false, error: 'Google Meet is not connected' });
    }

    const { space_id, skip_one_on_one, exclude_keywords, language } = req.body || {};
    if (space_id && !await canCreateInSpace(null, workspace_id, space_id, user_id)) {
      return res.status(403).json({ success: false, error: 'You cannot add decisions to that space' });
    }
    const keywords = (Array.isArray(exclude_keywords) ? exclude_keywords : String(exclude_keywords || '').split(','))
      .map(k => String(k).trim())
      .filter(Boolean)
      .slice(0, 20)
      .map(k => k.slice(0, 50));

    await connections.updateSettings(workspace_id, user_id, {
      space_id: space_id || null,
      skip_one_on_one: skip_one_on_one !== false,
      exclude_keywords: keywords,
      // Language outcomes are written in: 'auto' (the one spoken in each meeting) or a fixed one
      language: LANGUAGE_CODES.includes(language) ? language : 'auto'
    });
    res.json({ success: true });
  } catch (error) {
    console.error('❌ Failed to save Google Meet settings:', error);
    res.status(500).json({ success: false, error: 'Failed to save settings' });
  }
});

router.post('/api/integrations/google/sync', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    const connection = await connections.getConnection(workspace_id, user_id);
    if (!connection || connection.status !== 'active') {
      return res.status(404).json({ success: false, error: 'Google Meet is not connected' });
    }

    const { runForConnection } = require('../../jobs/meet-poller');
    const summary = await runForConnection(connection);
    if (!summary) return res.status(409).json({ success: false, error: 'A check is already running. Try again in a minute.' });
    if (summary.error) return res.status(502).json({ success: false, error: summary.error === 'revoked' ? 'Google access was revoked. Reconnect Google Meet.' : 'Checking Google Meet failed.' });

    track('google_meet_sync_completed', {
      meetings_processed: summary.meetingsProcessed,
      decisions_captured: summary.decisionsCaptured,
      action_items_captured: summary.results.reduce((sum, result) => sum + (result.actionItems ? result.actionItems.length : 0), 0)
    });

    res.json({
      success: true,
      meetings_processed: summary.meetingsProcessed,
      decisions_captured: summary.decisionsCaptured,
      outcomes_by_type: summary.outcomesByType || {},
      action_items_captured: summary.results.reduce((sum, r) => sum + (r.actionItems ? r.actionItems.length : 0), 0),
      results: summary.results.map(r => ({ title: r.title, status: r.status, reason: r.reason || null, decisions: r.decisions ? r.decisions.length : 0 }))
    });
  } catch (error) {
    console.error('❌ Google Meet sync failed:', error);
    res.status(500).json({ success: false, error: 'Checking Google Meet failed' });
  }
});

/** The signed-in user's active connection, or sends an error response and returns null */
async function activeConnection(req, res) {
  const { workspace_id, user_id } = req.session.user;
  const connection = await connections.getConnection(workspace_id, user_id);
  if (!connection) {
    res.status(404).json({ success: false, error: 'Google Meet is not connected' });
    return null;
  }
  if (connection.status !== 'active') {
    res.status(409).json({ success: false, error: 'Google access stopped working. Reconnect Google Meet.' });
    return null;
  }
  return connection;
}

router.get('/api/integrations/google/meetings', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { parseRange, findMeetings } = require('../../ingestion/meet-import');
    const range = parseRange(req.query.from, req.query.to);
    if (range.error) return res.status(400).json({ success: false, error: range.error });

    const connection = await activeConnection(req, res);
    if (!connection) return;

    const { meetings, truncated } = await findMeetings(connection, { from: range.from, to: range.to });
    res.json({ success: true, meetings, truncated });
  } catch (error) {
    console.error('❌ Listing Google Meet meetings failed:', error.message);
    res.status(502).json({ success: false, error: 'Could not load meetings from Google. Please try again.' });
  }
});

router.post('/api/integrations/google/imports', apiRateLimiter, express.json(), requireSession, async (req, res) => {
  try {
    const { startImport } = require('../../ingestion/meet-import');
    const connection = await activeConnection(req, res);
    if (!connection) return;

    const { meeting_ids, space_id } = req.body || {};
    const { workspace_id, user_id } = req.session.user;
    if (space_id && !await canCreateInSpace(null, workspace_id, space_id, user_id)) {
      return res.status(403).json({ success: false, error: 'You cannot add decisions to that space' });
    }

    const job = await startImport(connection, meeting_ids, space_id || null);
    if (job.error) return res.status(400).json({ success: false, error: job.error });

    track('google_meet_import_started', {
      meeting_count: job.total,
      scoped_to_space: Boolean(space_id)
    });

    res.status(202).json({ success: true, import_id: job.import_id, total: job.total });
  } catch (error) {
    console.error('❌ Starting Google Meet import failed:', error);
    res.status(500).json({ success: false, error: 'Could not start the import' });
  }
});

router.get('/api/integrations/google/imports/:importId', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { getImport } = require('../../ingestion/meet-import');
    const { workspace_id, user_id } = req.session.user;
    const job = await getImport(workspace_id, user_id, req.params.importId);
    if (!job) return res.status(404).json({ success: false, error: 'Import not found' });
    res.json({ success: true, import: job });
  } catch (error) {
    console.error('❌ Loading Google Meet import failed:', error);
    res.status(500).json({ success: false, error: 'Could not load the import' });
  }
});

router.post('/api/integrations/google/disconnect', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    await connections.disconnect(workspace_id, user_id);
    // Google Tasks sync stops with the connection (the tasks stay in the person's Google)
    await require('../../config/database').getDatabase().collection('google_task_links').deleteMany({ workspace_id, user_id });
    res.json({ success: true });
  } catch (error) {
    console.error('❌ Google Meet disconnect failed:', error);
    res.status(500).json({ success: false, error: 'Failed to disconnect' });
  }
});

router.put('/api/integrations/google/tasks-sync', apiRateLimiter, requireSession, async (req, res) => {
  try {
    const { workspace_id, user_id } = req.session.user;
    const enabled = req.body && req.body.enabled;
    if (typeof enabled !== 'boolean') return res.status(400).json({ success: false, error: 'enabled must be true or false' });
    const connection = await connections.getConnection(workspace_id, user_id);
    if (!connection || connection.status !== 'active') return res.status(409).json({ success: false, error: 'Connect Google first' });
    if (enabled && !connections.hasTasks(connection)) {
      // Google asks for the Tasks permission first; the callback turns it on
      return res.json({ success: true, needs_consent: true, url: '/integrations/google/connect?tasks=1' });
    }
    await connections.setTasksSync(workspace_id, user_id, enabled);
    track(enabled ? 'google_tasks_sync_enabled' : 'google_tasks_sync_disabled', {});
    console.log(`📅 Google Tasks sync ${enabled ? 'on' : 'off'} for ${user_id} in ${workspace_id}`);
    if (enabled) syncTasksSoon(workspace_id, user_id);
    res.json({ success: true, enabled });
  } catch (error) {
    console.error('❌ Failed to change the Google Tasks sync:', error.message);
    res.status(500).json({ success: false, error: 'Failed to save' });
  }
});

module.exports = router;
