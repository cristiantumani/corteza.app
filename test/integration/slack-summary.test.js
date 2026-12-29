const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex'); // the webhook is stored encrypted
process.env.SLACK_CLIENT_ID = process.env.SLACK_CLIENT_ID || 'test-client';
process.env.SLACK_CLIENT_SECRET = process.env.SLACK_CLIENT_SECRET || 'test-secret';

const { setupTestDatabase, skip } = require('../helpers/db');

// Keep the node:test IPC on stdout clean (see meet-import.test.js)
console.log = () => {};
console.warn = () => {};
console.error = () => {};

/**
 * Meeting summary to Slack (docs/specs/2026-12-slack-meeting-summary.md): sent once when its owner
 * finishes reviewing a meeting, never with sensitive items; a broken webhook is marked; the
 * connection routes work with Slack's OAuth. A local fake stands in for Slack.
 */
describe('meeting summary to Slack', { skip }, () => {
  const WS = 'WSLK';
  const MEETING = 'meet-slack-1';
  let cleanup;
  let db;
  let summary;
  let review;
  let fake;
  let fakeUrl;
  let app;
  let base;
  /** what the fake Slack received */
  const posts = [];
  /** what the fake answers to webhooks: [status, body] */
  let answer = [200, 'ok'];
  const cookies = { value: '' };

  async function request(path, options = {}) {
    const response = await fetch(base + path, { redirect: 'manual', ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}), ...(cookies.value ? { cookie: cookies.value } : {}) } });
    const set = response.headers.get('set-cookie');
    if (set) cookies.value = set.split(';')[0];
    return response;
  }

  const outcome = id => db.collection('decisions').findOne({ workspace_id: WS, id });
  const ingestion = () => db.collection('ingestions').findOne({ workspace_id: WS, external_id: MEETING });

  before(async () => {
    ({ cleanup } = await setupTestDatabase());
    db = require('../../src/config/database').getDatabase();
    const spaces = require('../../src/services/spaces');
    review = require('../../src/core/decisions/review-service');
    summary = require('../../src/integrations/slack/summary');

    fake = http.createServer((req, res) => {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        if (req.url === '/api/oauth.v2.access') {
          res.setHeader('Content-Type', 'application/json');
          const params = new URLSearchParams(body);
          return res.end(JSON.stringify(params.get('code') === 'good'
            ? { ok: true, team: { name: 'Acme' }, incoming_webhook: { url: 'https://hooks.slack.com/services/T1/B1/xyz', channel: '#producto' } }
            : { ok: false, error: 'invalid_code' }));
        }
        posts.push({ url: req.url, body: JSON.parse(body || '{}') });
        res.statusCode = answer[0];
        res.end(answer[1]);
      });
    });
    await new Promise(resolve => fake.listen(0, resolve));
    fakeUrl = `http://127.0.0.1:${fake.address().port}`;

    await db.collection('workspaces').insertOne({ workspace_id: WS, name: 'Acme' });
    await db.collection('workspace_members').insertMany([
      { workspace_id: WS, user_id: 'UA', user_name: 'Ana Rojas', email: 'ana@acme.com', removed_at: null, role: 'member', language: 'es' },
      { workspace_id: WS, user_id: 'UB', user_name: 'Bruno Díaz', email: 'bruno@acme.com', removed_at: null, role: 'member' }
    ]);
    const ana = await spaces.ensurePersonalSpace(WS, 'UA', 'Ana Rojas');
    const source = { type: 'google_meet', external_id: MEETING, title: 'Planificación comercial' };
    const timestamp = new Date().toISOString();
    await db.collection('ingestions').insertOne({ workspace_id: WS, user_id: 'UA', external_id: MEETING, title: 'Planificación comercial', status: 'completed', created_at: new Date() });
    await db.collection('decisions').insertMany([
      { workspace_id: WS, space_id: ana.space_id, user_id: 'UA', id: 1, type: 'decision', text: 'Lanzar el plan *anual* <@U123>', capture: 'ai', source_details: source, timestamp },
      { workspace_id: WS, space_id: ana.space_id, user_id: 'UA', id: 2, type: 'open_question', text: '¿Quién aprueba descuentos?', owner_name: 'Bruno', capture: 'ai', source_details: source, timestamp, resolution_status: 'open' },
      { workspace_id: WS, space_id: ana.space_id, user_id: 'UA', id: 3, type: 'risk', text: 'Salida de Carla', capture: 'ai', sensitive: true, private_to: 'UA', review_status: 'confirmed', source_details: source, timestamp }
    ]);
    await db.collection('action_items').insertMany([
      { workspace_id: WS, space_id: ana.space_id, item_id: 'act_s1', text: 'Ana prepara la página de precios', owners: [{ name: 'Ana Rojas', user_id: 'UA' }], owner_ids: ['UA'], status: 'open', due_date: '2027-01-10', source, created_at: new Date() },
      { workspace_id: WS, space_id: ana.space_id, item_id: 'act_s2', text: 'Hablar con Carla', owners: [{ name: 'Ana Rojas', user_id: 'UA' }], owner_ids: ['UA'], status: 'open', sensitive: true, private_to: 'UA', source, created_at: new Date() }
    ]);
    await summary.saveConnection(WS, 'UA', { url: `${fakeUrl}/hook/ana`, channel: '#producto', team_name: 'Acme' }, { allowAnyUrl: true });

    const express = require('express');
    const session = require('express-session');
    app = express();
    app.use(session({ secret: 'test', resave: false, saveUninitialized: false }));
    app.use(express.json());
    app.get('/test/login', (req, res) => {
      req.session.user = { user_id: 'UA', user_name: 'Ana Rojas', workspace_id: WS, workspace_name: 'Acme', email: 'ana@acme.com' };
      req.session.save(() => res.send('ok'));
    });
    const routes = require('../../src/http/slack-summary');
    routes.setSlackApi(`${fakeUrl}/api`);
    app.use(routes);
    await new Promise(resolve => { app.server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${app.server.address().port}`;
    await request('/test/login');
  });

  after(async () => {
    if (app && app.server) app.server.close();
    if (fake) fake.close();
    if (cleanup) await cleanup();
  });

  test('nothing goes out while something waits for review; the last review sends it once, without sensitive items', async () => {
    await review.confirmDecision(await outcome(1), { user_id: 'UA' });
    await summary.settle();
    assert.equal(posts.length, 0, 'the question still waits for review');

    await review.confirmDecision(await outcome(2), { user_id: 'UA' });
    await summary.settle();
    assert.equal(posts.length, 1);
    const message = posts[0].body;
    const text = JSON.stringify(message.blocks);
    assert.equal(posts[0].url, '/hook/ana');
    assert.match(text, /Planificación comercial/);
    assert.match(text, /Decisiones/, 'in Ana’s language');
    assert.match(text, /Ana prepara la página de precios · Ana Rojas · 2027-01-10/);
    assert.match(text, /¿Quién aprueba descuentos\? · Bruno/);
    assert.ok(!text.includes('Carla'), 'sensitive items never leave');
    assert.ok(!text.includes('<@U123>') && text.includes('&lt;@U123&gt;'), 'no mentions from the content');
    assert.match(text, /dashboard\?tab=meetings&meeting=meet-slack-1/);
    const row = await ingestion();
    assert.ok(row.slack_summary_sent_at);
    assert.equal(row.slack_summary_channel, '#producto');

    // Another review later doesn't send it again
    await review.confirmDecision(await outcome(1), { user_id: 'UA' });
    await summary.settle();
    assert.equal(posts.length, 1);
  });

  test('a colleague’s review doesn’t send someone else’s meeting', async () => {
    await summary.saveConnection(WS, 'UB', { url: `${fakeUrl}/hook/bruno`, channel: '#bruno' }, { allowAnyUrl: true });
    assert.equal(await summary.onReviewed({ workspace_id: WS, external_id: MEETING, reviewer_id: 'UB' }), false);
    assert.equal(posts.length, 1);
  });

  test('Send to Slack posts it again; a broken webhook is marked and shows as not sent', async () => {
    const again = await request('/api/meetings/slack-summary', { method: 'POST', body: JSON.stringify({ meeting_id: MEETING }) });
    assert.equal(again.status, 200);
    assert.equal(posts.length, 2);

    answer = [404, 'no_service'];
    const broken = await request('/api/meetings/slack-summary', { method: 'POST', body: JSON.stringify({ meeting_id: MEETING }) });
    assert.equal(broken.status, 502);
    const status = await (await request('/api/integrations/slack/summary')).json();
    assert.equal(status.connected, true);
    assert.equal(status.broken, true);
    answer = [200, 'ok'];

    const other = await request('/api/meetings/slack-summary', { method: 'POST', body: JSON.stringify({ meeting_id: 'not-mine' }) });
    assert.equal(other.status, 409, 'not sent while the connection is broken');
  });

  test('connecting: Slack’s OAuth with a state check stores the webhook encrypted; disconnect deletes it', async () => {
    const start = await request('/integrations/slack/summary/connect');
    assert.equal(start.status, 302);
    const location = new URL(start.headers.get('location'));
    assert.equal(location.hostname, 'slack.com');
    assert.equal(location.searchParams.get('scope'), 'incoming-webhook');
    const state = location.searchParams.get('state');

    const forged = await request(`/integrations/slack/summary/callback?code=good&state=wrong`);
    assert.match(forged.headers.get('location'), /slack_summary=expired/);

    const again = new URL((await request('/integrations/slack/summary/connect')).headers.get('location'));
    const done = await request(`/integrations/slack/summary/callback?code=good&state=${again.searchParams.get('state')}`);
    assert.match(done.headers.get('location'), /slack_summary=connected/);
    assert.notEqual(state, again.searchParams.get('state'));

    const raw = await require('../../src/config/database').getRawDatabase().collection('slack_summary_connections').findOne({ workspace_id: WS, user_id: 'UA' });
    assert.equal(raw.channel, '#producto');
    assert.equal(raw.broken_at, null, 'reconnecting clears broken');
    assert.ok(!JSON.stringify(raw).includes('hooks.slack.com'), 'the webhook is stored encrypted');

    const status = await (await request('/api/integrations/slack/summary')).json();
    assert.deepEqual({ connected: status.connected, channel: status.channel, team: status.team_name, broken: status.broken }, { connected: true, channel: '#producto', team: 'Acme', broken: false });

    assert.equal((await request('/api/integrations/slack/summary', { method: 'DELETE' })).status, 200);
    assert.equal((await (await request('/api/integrations/slack/summary')).json()).connected, false);
    assert.equal((await request('/api/integrations/slack/summary/test', { method: 'POST' })).status, 404);
  });
});
