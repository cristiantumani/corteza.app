const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { setupTestDatabase, skip } = require('../helpers/db');

process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
process.env.BASE_URL = 'https://app.example.com';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || require('crypto').randomBytes(32).toString('hex'); // the refresh token is stored encrypted

console.log = () => {};
console.warn = () => {};

/**
 * One Reconnect brings everything back: when a lost connection had "My action items in Google
 * Calendar" on, reconnecting asks Google for Tasks again and keeps the sync on, with no second step.
 */
describe('Reconnect Google keeps the Google Tasks sync', { skip }, () => {
  const WS = 'WRECONNECT';
  const TASKS = 'https://www.googleapis.com/auth/tasks';
  let cleanup;
  let db;
  let connections;
  let server;
  let base;
  let session;
  let granted;

  const user = { workspace_id: WS, user_id: 'UA', user_name: 'Ana', email: 'ana@kestrel.com' };
  const get = path => fetch(base + path, { redirect: 'manual' });
  const connection = () => db.collection('google_connections').findOne({ workspace_id: WS, user_id: 'UA' });

  /** Disclosure page → Continue → Google (the scopes asked) → callback with what the person allowed */
  async function reconnect() {
    const page = await (await get('/integrations/google/connect')).text();
    const href = page.match(/href="(\/integrations\/google\/connect\?continue=1[^"]*)"/)[1].replace(/&amp;/g, '&');
    const toGoogle = await get(href);
    const scopes = new URL(toGoogle.headers.get('location')).searchParams.get('scope').split(' ');
    const callback = await get(`/integrations/google/callback?code=c&state=${session.googleConnect.state}`);
    return { scopes, settings: callback.headers.get('location') };
  }

  before(async () => {
    ({ cleanup } = await setupTestDatabase());
    db = require('../../src/config/database').getDatabase();
    connections = require('../../src/integrations/google/connections');
    // Google's token exchange: grants the scopes this test chooses
    connections.exchangeConnectCode = async () => ({ refreshToken: 'refresh', email: user.email, grantedScopes: granted });
    const app = express();
    app.use((req, res, next) => {
      req.session = session;
      next();
    });
    app.use(require('../../src/integrations/google/routes'));
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    session = { user, save: callback => callback() };
    await db.collection('google_connections').deleteMany({ workspace_id: WS });
  });

  after(async () => {
    if (server) server.close();
    if (cleanup) await cleanup();
  });

  const meetScopes = () => ['openid', 'email', ...connections.MEET_SCOPES, connections.CALENDAR_SCOPE];

  test('lost with the sync on: one Reconnect asks for Tasks and the sync stays on', async () => {
    await db.collection('google_connections').insertOne({ workspace_id: WS, user_id: 'UA', status: 'revoked', scopes: [...meetScopes(), TASKS], tasks_sync: true });
    granted = [...meetScopes(), TASKS];
    const { scopes, settings } = await reconnect();
    assert.ok(scopes.includes(TASKS), 'Google is asked for Tasks in the same step');
    assert.match(settings, /google=connected/);
    const saved = await connection();
    assert.equal(saved.status, 'active');
    assert.equal(saved.tasks_sync, true);
    assert.ok(connections.hasTasks(saved));
  });

  test('Tasks unticked on reconnect: connected anyway, the sync turns off', async () => {
    await db.collection('google_connections').insertOne({ workspace_id: WS, user_id: 'UA', status: 'revoked', scopes: [...meetScopes(), TASKS], tasks_sync: true });
    granted = meetScopes();
    const { settings } = await reconnect();
    assert.match(settings, /google=connected/);
    assert.doesNotMatch(settings, /google_error/);
    assert.equal((await connection()).tasks_sync, false);
  });

  test('the sync was off, or the person disconnected by hand: Tasks isn’t asked', async () => {
    await db.collection('google_connections').insertOne({ workspace_id: WS, user_id: 'UA', status: 'revoked', scopes: meetScopes(), tasks_sync: false });
    granted = meetScopes();
    assert.equal((await reconnect()).scopes.includes(TASKS), false);

    await db.collection('google_connections').deleteMany({ workspace_id: WS }); // Disconnect deletes the connection
    assert.equal((await reconnect()).scopes.includes(TASKS), false);
  });
});
