const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSummary, slackMessage, escapeMrkdwn, MAX_PER_SECTION } = require('../../src/core/meetings/meeting-summary');
const { translate } = require('../../src/core/i18n/i18n');

const t = (key, vars) => translate('en', key, vars);
const ingestion = { title: 'Pricing review', occurred_at: '2026-12-29T10:00:00Z' };

test('buildSummary leaves out sensitive, dismissed, replaced and cancelled items and counts what waits for review', () => {
  const summary = buildSummary('m1', ingestion, {
    outcomes: [
      { type: 'decision', text: 'Annual plan in January', capture: 'ai', review_status: 'confirmed' },
      { type: 'decision', text: 'Old price', capture: 'manual', replaced_by: { id: 9 } },
      { type: 'risk', text: 'Carla leaves', capture: 'ai', review_status: 'confirmed', sensitive: true },
      { type: 'risk', text: 'Supplier is late', capture: 'ai', review_status: null, resolution_status: 'resolved', resolution_kind: 'acknowledged' },
      { type: 'open_question', text: 'Who approves discounts?', capture: 'ai', review_status: 'confirmed', owner_name: 'Bruno' }
    ],
    action_items: [
      { text: 'Pricing page', owners: [{ name: 'Ana' }], due_date: '2027-01-10', status: 'open' },
      { text: 'Talk to Carla', owners: [{ name: 'Ana' }], status: 'open', sensitive: true },
      { text: 'Dropped idea', owners: [], status: 'cancelled' }
    ]
  });
  assert.equal(summary.pending, 1);
  assert.deepEqual(summary.counts, { decision: 1, action_item: 1, open_question: 1, risk: 1 });
  assert.equal(summary.sections.risk[0].state, 'acknowledged');
  assert.equal(summary.total, 4);
});

test('slackMessage: header, sections with owners and dates, capped sections, a link, no formatting from the content', () => {
  const many = Array.from({ length: MAX_PER_SECTION + 3 }, (_, i) => ({ type: 'decision', text: `Decision ${i}`, capture: 'manual' }));
  const summary = buildSummary('m1', ingestion, { outcomes: many, action_items: [{ text: 'Ship <it> & *now*', owners: [], status: 'open' }] });
  const message = slackMessage(summary, { t, link: 'https://app.corteza.app/dashboard?tab=meetings&meeting=m1', sharedBy: 'Ana' });
  assert.equal(message.blocks[0].type, 'header');
  assert.match(message.blocks[0].text.text, /^Pricing review · Dec 29$/);
  const decisions = message.blocks[1].text.text;
  assert.match(decisions, /^\*Decisions\*/);
  assert.match(decisions, /and 3 more in Corteza/);
  assert.equal((decisions.match(/^• /gm) || []).length, MAX_PER_SECTION);
  const actions = message.blocks[2].text.text;
  assert.match(actions, /Ship &lt;it&gt; &amp; /);
  assert.match(actions, /no date/);
  assert.ok(!/(^|[^\u200b])\*now\*/.test(actions), 'asterisks from the content are neutralized');
  assert.equal(message.blocks.at(-2).elements[0].url, 'https://app.corteza.app/dashboard?tab=meetings&meeting=m1');
  assert.match(message.blocks.at(-1).elements[0].text, /Shared by Ana from Corteza/);
  assert.equal(escapeMrkdwn('a\n\nb'), 'a b');
});
