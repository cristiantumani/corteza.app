const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { setupTestDatabase, skip } = require('../helpers/db');

console.log = () => {};
console.warn = () => {};
console.error = () => {};

/**
 * Decisions revisited (docs/specs/2026-12-decisions-revisited.md): a new decision that changes an
 * earlier one replaces it on Confirm (Undo clears it); one that repeats it counts as "decided again".
 */
describe('decisions revisited: changes replace on confirm, repeats count, only your spaces', { skip }, () => {
  const WS = 'WREV';
  let db;
  let cleanup;
  let server;
  let base;
  let mine;
  let colleagues;
  const sessionUser = { workspace_id: WS, user_id: 'UC', user_name: 'Cristian Tumani' };
  const daysAgo = days => new Date(Date.now() - days * 24 * 3600 * 1000);

  // Fake embeddings: pricing launch → [1, 0], ISO 27001 → [0, 1]
  const embed = async text => (/pricing/i.test(text) ? [1, 0] : /ISO/i.test(text) ? [0, 1] : [0.5, 0.5]);
  /** Fake Claude: the May launch changes the March one; the second ISO decision repeats the first */
  async function judge(prompt) {
    const label = (side, text) => (prompt.match(new RegExp(`^(${side}\\d+) \\[Decision\\][^\\n]*\\n\\s+${text}`, 'm')) || [])[1];
    const links = [];
    const may = label('N', 'Movemos el lanzamiento del pricing a mayo');
    const march = label('E', 'Lanzamos el nuevo pricing en marzo');
    if (may && march) links.push({ new: may, earlier: march, relation: 'changes', reason: 'De marzo a mayo' });
    const iso = label('N', 'No vamos por ISO 27001 este año');
    const isoBefore = label('E', 'No hacemos ISO 27001 este año');
    if (iso && isoBefore) links.push({ new: iso, earlier: isoBefore, relation: 'repeats', reason: 'Se decide otra vez' });
    return JSON.stringify({ links });
  }

  async function request(method, path, body) {
    const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  }

  const outcome = (id, spaceId, text, days, meeting, extra = {}) => ({
    workspace_id: WS, space_id: spaceId, id, type: 'decision', text, user_id: spaceId === mine.space_id ? 'UC' : 'UM',
    capture: 'ai', review_status: 'confirmed', embedding: null, timestamp: daysAgo(days).toISOString(), created_at: daysAgo(days),
    source_details: { type: 'google_meet', external_id: meeting, title: 'Weekly Ops' }, ...extra
  });

  before(async () => {
    ({ cleanup } = await setupTestDatabase());
    db = require('../../src/config/database').getDatabase();
    await db.collection('workspace_members').insertMany([
      { workspace_id: WS, user_id: 'UC', user_name: 'Cristian Tumani', role: 'member', removed_at: null },
      { workspace_id: WS, user_id: 'UM', user_name: 'Martín Marchant', role: 'member', removed_at: null }
    ]);
    const { ensurePersonalSpace } = require('../../src/services/spaces');
    mine = await ensurePersonalSpace(WS, 'UC', 'Cristian Tumani');
    colleagues = await ensurePersonalSpace(WS, 'UM', 'Martín Marchant');
    await db.collection('decisions').insertMany([
      outcome(1, mine.space_id, 'Lanzamos el nuevo pricing en marzo', 60, 'meet_aug'),
      outcome(2, mine.space_id, 'No hacemos ISO 27001 este año', 40, 'meet_sep'),
      outcome(3, colleagues.space_id, 'Lanzamos el pricing de Martín en marzo', 50, 'meet_m')
    ]);
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.session = { user: sessionUser }; next(); });
    app.use(require('../../src/http/decision-review'));
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) server.close();
    await cleanup();
  });

  test('linking flags changes and repeats against my earlier decisions, never a colleague\'s', async () => {
    const { linkAcrossMeetings } = require('../../src/core/links/cross-meeting');
    await db.collection('decisions').insertMany([
      outcome(10, mine.space_id, 'Movemos el lanzamiento del pricing a mayo', 0, 'meet_nov', { review_status: null }),
      outcome(11, mine.space_id, 'No vamos por ISO 27001 este año', 0, 'meet_nov', { review_status: null })
    ]);
    const decisions = await db.collection('decisions').find({ id: { $in: [10, 11] } }).toArray();
    const result = await linkAcrossMeetings({ workspaceId: WS, spaceIds: [mine.space_id], ownerId: 'UC', meetingId: 'meet_nov', occurredAt: new Date(), decisions }, { embed, judge });
    assert.deepEqual(result.links.map(l => `${l.newItem.id}:${l.earlier.id}:${l.relation}`).sort(), ['10:1:changes', '11:2:repeats']);
    const saved = await db.collection('decisions').findOne({ id: 10 });
    assert.deepEqual(saved.resolves.map(r => `${r.kind}:${r.id}:${r.relation}:${r.status}`), ['decision:1:changes:suggested']);
    assert.equal(saved.resolves[0].reason, 'De marzo a mayo');
    assert.equal((await db.collection('decisions').findOne({ id: 1 })).replaced_by, undefined, 'nothing is replaced before a person confirms');
  });

  test('confirm replaces the earlier decision, its history says so, and undo clears it', async () => {
    const links = await request('GET', '/api/decisions/10/links');
    assert.deepEqual(links.body.may_close.map(l => `${l.id}:${l.relation}`), ['1:changes']);
    assert.equal(links.body.may_close[0].text, 'Lanzamos el nuevo pricing en marzo');

    const confirmed = await request('POST', '/api/decisions/10/review', { action: 'confirm', close: [{ kind: 'decision', id: 1 }] });
    assert.deepEqual(confirmed.body.closed, [{ kind: 'decision', id: 1 }]);
    const replaced = await db.collection('decisions').findOne({ id: 1 });
    assert.equal(replaced.replaced_by.id, 10);
    assert.equal(replaced.replaced_by.by, 'UC');

    const history = await request('GET', '/api/decisions/1/links');
    assert.equal(history.body.replaced_by.id, 10);
    assert.equal(history.body.replaced_by.text, 'Movemos el lanzamiento del pricing a mayo');
    assert.deepEqual((await request('GET', '/api/decisions/10/links')).body.may_close, [], 'no longer offered once replaced');

    const undo = await request('POST', '/api/decisions/10/links/reopen', { items: [{ kind: 'decision', id: 1 }] });
    assert.deepEqual(undo.body.reopened, [{ kind: 'decision', id: 1 }]);
    assert.equal((await db.collection('decisions').findOne({ id: 1 })).replaced_by, undefined);
  });

  test('a repeat closes nothing and counts as "decided again" on the earlier decision', async () => {
    const links = await request('GET', '/api/decisions/11/links');
    assert.deepEqual(links.body.may_close.map(l => `${l.id}:${l.relation}`), ['2:repeats']);
    const tried = await request('POST', '/api/decisions/11/links/close', { close: [{ kind: 'decision', id: 2 }] });
    assert.deepEqual(tried.body.closed, [], 'a repeat is never closed or replaced');
    assert.equal((await db.collection('decisions').findOne({ id: 2 })).replaced_by, undefined);

    const history = await request('GET', '/api/decisions/2/links');
    assert.deepEqual(history.body.decided_again.map(d => d.id), [11]);
    assert.equal(history.body.decided_again[0].meeting, 'Weekly Ops');
  });

  test('a replaced decision is left out of later linking', async () => {
    const { loadEarlierItems } = require('../../src/core/links/cross-meeting');
    await db.collection('decisions').updateOne({ id: 1 }, { $set: { replaced_by: { id: 10, at: new Date(), by: 'UC' } } });
    const earlier = await loadEarlierItems({ workspaceId: WS, spaceIds: [mine.space_id], ownerId: 'UC', meetingId: 'meet_dec', before: new Date(Date.now() + 1000) });
    assert.ok(!earlier.some(item => item.id === 1), 'the replaced March launch is history');
    assert.ok(earlier.some(item => item.id === 10), 'the May launch is current');
  });
});
