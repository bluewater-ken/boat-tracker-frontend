// Run: node --test src/dashboard/rules.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { noDollars } from './dollars.ts';
import { buildBoats, buildFeed, buildThroughput, columnOf, keyParts, mergeFeed, unseen } from './shop.ts';
import { buyer, hull } from './types.ts';

// BRD acceptance: 25 messages with amounts written different ways show none of them.
const AMOUNTS: [string, RegExp][] = [
  ['Submitted a 23T build, $196,033', /196|033/],
  ['Would you take 250k for it?', /250/],
  ['Looking to stay under 275K', /275/],
  ['Budget is $250-300k all in', /250|300/],
  ['somewhere between 200 and 250k', /200|250/],
  ['200-225k is my range', /200|225/],
  ['It comes to $1.2M with motors', /1\.2/],
  ['about 1.2 million', /1\.2/],
  ['2.5 mil for both', /2\.5/],
  ['Deposit of 25150 sent', /25150/],
  ['price is 2400 for the T top', /2400/],
  ['They offered 245000', /245/],
  ['Offer: 85000 cash', /85/],
  ['The wire for 48,500 went out', /48|500/],
  ['Invoice total 1,250.00', /1,250|250/],
  ['paid 4500.00 today', /4500/],
  ['USD 15000 due Friday', /15000|15/],
  ['1500 dollars more for the tower', /1500/],
  ['900 bucks', /900/],
  ['US$ 40000', /40/],
  ['two hundred fifty thousand', /hundred|fifty|thousand/],
  ['half a million dollars', /half|million/],
  ['ten grand off', /ten|grand/],
  ['knock 10 grand off', /10|grand/],
  ['€900 shipping', /900/],
  ['I can do $ 310 000', /310|000/],
  ['Quoted him 312,450 last week', /312|450/],
];
for (const [text, leak] of AMOUNTS) {
  test(`hides the amount in "${text}"`, () => {
    const s = noDollars(text);
    assert.match(s, /\[amount\]/);
    assert.doesNotMatch(s.replaceAll('[amount]', ''), leak, s);
  });
}
for (const text of ['36011 hull pulled', '25T055', 'Re: BW 2850', 'twin 300s on the 25T', 'Sea trial at 10:30 on Dec 22', 'Call 772-555-0142', 'Timeline: 6-12 months', 'Install Rod Holders & Cup Holders', 'I need two more weeks', 'Order 4471']) {
  test(`leaves "${text}" alone`, () => assert.equal(noDollars(text), text));
}

test('checklists land in the column BOSS puts them in', () => {
  assert.equal(columnOf('Backline -- Hull'), 'Back Line');
  assert.equal(columnOf('Console, Hardtop, and Leaning Post'), 'Consoles');
  assert.equal(columnOf('Stringer Grid — 36 (WIP)'), 'Back Line');
  assert.equal(columnOf('Quality Control'), 'QC');
  assert.equal(columnOf('25T Front Line'), 'Front Line');
  assert.equal(columnOf('❌ OLD — DELETE Hull'), null);
  assert.equal(columnOf('Build Improvements'), null);
});

test('key parts: every standard part counts, N/A does not, open and late first', () => {
  const parts = keyParts(['Motors', 'Trailer', 'Gelcoat'], [
    { boat_id: 'X', part_name: 'Motors', status: 'Received', received_at: '2026-12-10T10:00:00Z', flag_partial: true, flag_late: true },
    { boat_id: 'X', part_name: 'Trailer', na: true },
    { boat_id: 'X', part_name: 'Radar', is_custom: true, status: 'Ordered', expected_delivery: '2026-12-01' },
  ], '2026-12-20');
  assert.deepEqual(parts.map((p) => [p.part, p.status, p.late, p.partial]), [['Radar', 'Ordered', true, false], ['Gelcoat', 'Not Ordered', false, false], ['Motors', 'Received', false, true]]);
});

const raw = {
  boats: [
    { boat_id: 'A', global_status: 'Glass Shop', customer_name: 'Ann', boat_model: '25T' },
    { boat_id: 'B', global_status: 'QC', customer_name: 'Bo', boat_model: '23T' },
    { boat_id: 'C', global_status: 'Backlog' }, { boat_id: 'D', global_status: 'Backlog' },
    { boat_id: 'E', global_status: 'Delivered' }, { boat_id: 'F', global_status: 'QC', is_spare: true },
  ],
  lamination: [
    { boat_id: 'A', task_name: 'Hull', status: 'In Progress', start_date: '2026-12-15' },
    { boat_id: 'A', task_name: 'Glass Kit', status: 'Complete' }, { boat_id: 'A', task_name: 'Grid', na: true },
    { boat_id: 'A', task_name: 'Transducer Type', status: 'Complete' },
    { boat_id: 'C', task_name: 'Boxes', status: 'Pulled' }, { boat_id: 'E', task_name: 'Hull', status: 'In Progress' },
  ],
  assembly: {
    work_centers: [{ id: 'h', name: 'Backline -- Hull' }, { id: 'd', name: 'Backline -- Deck' }, { id: 'quality-control', name: 'Quality Control' }],
    rows: [
      { boat_id: 'B', work_center_id: 'h', completed_items: 4, total_items: 5, remaining: ['**Fit $400 pump**', '🛑 SECTION 🛑'] },
      { boat_id: 'B', work_center_id: 'd', completed_items: 3, total_items: 3 },
      { boat_id: 'B', work_center_id: 'quality-control', completed_items: 1, total_items: 2, items: [{ name: 'Check **Horn**' }] },
    ],
  },
  parts: [], standard: ['Motors'],
};
test('boats in build: furthest along first, right counts, no delivered or spare boats', () => {
  const { boats, laminating, ahead } = buildBoats(raw, '2026-12-20');
  assert.deepEqual(boats.map((b) => b.id), ['B', 'A']);
  assert.deepEqual(boats[0].cells, [{ done: 0, total: 13 }, { done: 7, total: 8 }, null, null, { done: 1, total: 2 }]);
  assert.deepEqual(boats[1].cells[0], { done: 1, total: 12 });
  assert.deepEqual(boats[0].stations?.find((s) => s.name.endsWith('Hull'))?.open, ['Fit [amount] pump']);
  assert.deepEqual(laminating, [{ part: 'Hull', boat: 'A', days: 5 }]);
  assert.deepEqual(ahead, [{ boat: 'C', done: 1, total: 13 }]);
});

test('feed leaves out schedule moves, questions and loose photos, newest first', () => {
  const feed = buildFeed([
    { id: 1, type: 'PART_RECEIVED', title: 'Lights received', boat_id: 'A', created_at: '2026-12-18T14:02:00Z' },
    { id: 2, type: 'APP_TASK_UPDATED', work_center_name: 'Lamination', title: 'Liner → Complete/On Mold', boat_id: 'A', created_at: '2026-12-19T14:02:00Z' },
    { id: 3, type: 'STAGE_CHANGED', title: 'x', created_at: '2026-12-19T15:00:00Z' }, { id: 4, type: 'QUESTION_POSTED', title: 'x', created_at: '2026-12-19T15:00:00Z' },
    { id: 5, type: 'PHOTO_ADDED', title: 'x', created_at: '2026-12-19T15:00:00Z' },
  ]);
  assert.deepEqual(feed.map((f) => [f.dept, f.text]), [['Lamination', 'Liner done, on the mold'], ['Parts', 'Lights received']]);
});

test('throughput sorts a QC check from assembly work and knows where its job list starts', () => {
  const t = buildThroughput([{ date: '2026-12-18', glass: 1, assembly: 2, qc: 1 }], [
    { id: 1, type: 'CHECKLIST_ITEM_COMPLETED', title: 'Check Horn', boat_id: 'B', created_at: '2026-12-18T14:00:00Z' },
    { id: 2, type: 'CHECKLIST_ITEM_COMPLETED', title: 'Check Horn', boat_id: 'A', created_at: '2026-12-18T14:00:00Z' },
    { id: 3, type: 'APP_TASK_UPDATED', work_center_name: 'Lamination', title: 'Hull → In Progress', boat_id: 'A', created_at: '2026-12-16T14:00:00Z' },
  ], raw.assembly, '2026-12-20');
  assert.deepEqual(t.jobs.map((j) => j.dept), ['qc', 'assembly']);
  assert.equal(t.days.length, 90);
  assert.equal(t.jobsFrom, '2026-12-17');
  assert.equal(buildThroughput([{ date: '2026-12-18', assembly: 3 }], [], {}, '2026-12-20').hasQc, false);
});

test('checklist headings stay out of the feed, and a name after the hull number is split off', () => {
  const e = { id: 1, type: 'CHECKLIST_ITEM_COMPLETED', boat_id: '23T099', created_at: '2026-12-16T20:50:00Z' };
  assert.deepEqual(buildFeed([{ ...e, title: '🛑Liner🛑' }, { ...e, id: 2, title: 'Check Logos' }]).map((f) => f.text), ['Check Logos done']);
  assert.equal(hull('25T054 - Moriches'), '25T054');
  assert.equal(buyer({ id: '25T054 - Moriches', customer: 'AC' }), 'Moriches · AC');
  assert.equal(buyer({ id: '25T055', customer: 'Zabrowski' }), 'Zabrowski');
});

test('the minute check adds new feed lines on top, once, and marks only what came after the last look', () => {
  const f = (id: string, at: string) => ({ id, dept: 'Assembly' as const, boat: '25T055', text: id, at, photos: false });
  const old = [f('b', '2026-12-20T10:00:00Z'), f('a', '2026-12-20T09:00:00Z')];
  const merged = mergeFeed([f('c', '2026-12-20T11:00:00Z'), f('b', '2026-12-20T10:00:00Z')], old);
  assert.deepEqual(merged.map((x) => x.id), ['c', 'b', 'a']);
  assert.deepEqual(unseen(merged, '2026-12-20T10:00:00Z').map((x) => x.id), ['c']);
  assert.deepEqual(unseen(merged, null), []);
});
