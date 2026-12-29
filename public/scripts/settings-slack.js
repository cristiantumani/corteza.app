/**
 * Settings → Meeting summaries in Slack: connect one channel (Slack's own picker), send a test,
 * change the channel, disconnect. Talks to /api/integrations/slack/summary (src/http/slack-summary.js);
 * spec docs/specs/2026-12-slack-meeting-summary.md.
 */
(function() {
  'use strict';
  const t = window.t || (key => key); // public/scripts/i18n.js
  const $ = id => document.getElementById(id);
  const CONNECT_URL = '/integrations/slack/summary/connect';

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  async function api(method, path) {
    const response = await fetch(path, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) throw new Error(data.error || 'failed');
    return data;
  }

  /** The result of coming back from Slack (?slack_summary=…) */
  function notice() {
    const value = new URLSearchParams(window.location.search).get('slack_summary');
    if (!value) return '';
    const known = ['connected', 'cancelled', 'expired', 'failed', 'unavailable'];
    const key = known.includes(value) ? value : 'failed';
    const tone = key === 'connected' ? 'text-success-ink' : 'text-error';
    return `<p class="text-sm font-semibold ${tone}" role="status">${escapeHtml(t(`settings.slackSummary.notice.${key}`))}</p>`;
  }

  function render(data) {
    const section = $('slack-summary');
    const body = $('slack-summary-body');
    if (!section || !body) return;
    if (!data.available) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    const connect = label => `<a href="${CONNECT_URL}" class="self-start bg-primary text-on-primary rounded-lg py-2 px-4 text-sm font-semibold">${escapeHtml(label)}</a>`;
    if (!data.connected) {
      body.innerHTML = `${notice()}
        <p class="text-sm text-on-surface-variant">${escapeHtml(t('settings.slackSummary.how'))}</p>
        ${connect(t('settings.slackSummary.connect'))}`;
      return;
    }
    const where = data.team_name
      ? t('settings.slackSummary.goesToTeam', { channel: data.channel || '', team: data.team_name })
      : t('settings.slackSummary.goesTo', { channel: data.channel || '' });
    body.innerHTML = `${notice()}
      ${data.broken ? `<p class="text-sm font-semibold text-error" role="alert">${escapeHtml(t('settings.slackSummary.broken'))}</p>` : `<p class="text-sm text-on-surface">${escapeHtml(where)}</p>`}
      <p class="text-sm text-on-surface-variant">${escapeHtml(t('settings.slackSummary.when'))}</p>
      <div class="flex flex-wrap items-center gap-3">
        ${data.broken ? connect(t('settings.slackSummary.reconnect')) : `<button type="button" id="slack-summary-test" class="border border-outline-variant rounded-lg py-2 px-3 text-sm font-semibold text-on-surface hover:bg-surface-container-low">${escapeHtml(t('settings.slackSummary.test'))}</button>
        <a href="${CONNECT_URL}" class="text-sm font-semibold text-on-surface underline hover:no-underline">${escapeHtml(t('settings.slackSummary.change'))}</a>`}
        <button type="button" id="slack-summary-disconnect" class="text-sm font-semibold text-error hover:underline">${escapeHtml(t('settings.slackSummary.disconnect'))}</button>
        <span id="slack-summary-status" class="text-sm text-on-surface-variant" role="status"></span>
      </div>`;
    const test = $('slack-summary-test');
    if (test) test.addEventListener('click', async () => {
      test.disabled = true;
      const status = $('slack-summary-status');
      try {
        await api('POST', '/api/integrations/slack/summary/test');
        status.textContent = t('settings.slackSummary.testSent');
      } catch (error) {
        status.textContent = t('settings.slackSummary.testFailed');
        if (error.message === 'broken') load();
      } finally {
        test.disabled = false;
      }
    });
    $('slack-summary-disconnect').addEventListener('click', async event => {
      if (!window.confirm(t('settings.slackSummary.disconnectConfirm'))) return;
      event.target.disabled = true;
      try {
        await api('DELETE', '/api/integrations/slack/summary');
      } finally {
        load();
      }
    });
  }

  async function load() {
    try {
      render(await api('GET', '/api/integrations/slack/summary'));
    } catch {
      const section = $('slack-summary');
      if (section) section.classList.add('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', load);
})();
