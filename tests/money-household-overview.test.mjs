import test from 'node:test';
import assert from 'node:assert/strict';
import { householdOverview } from '../js/money-household-overview.mjs';
import { overviewFixture } from './fixtures/money-overview.mjs';
import { balances } from '../js/money-engine.mjs';

test('overview reconciles all household cash, counts purchases/payments once and never changes the plan', () => {
  const model = overviewFixture(),
    before = JSON.stringify(model),
    view = householdOverview(model, '2027-01', '2027-01-15');
  assert.equal(view.totals.income, 755000);
  assert.equal(view.totals.outflow, 119000);
  assert.equal(view.totals.net, 636000);
  assert.equal(
    view.accounts.reduce((n, a) => n + a.ending - a.opening, 0),
    view.totals.net,
  );
  assert.equal(view.categories.find((b) => b.id === 'food').spent, 25000);
  assert.equal(view.categories.find((b) => b.id === 'food').remaining, 35000);
  assert.equal(
    view.accounts.some((a) => a.id === 'business'),
    false,
  );
  assert.equal(JSON.stringify(model), before);
  assert.ok(view.debtRoom > 0);
});
test('paydays combine account allocations; bills retain funding accounts; YOY is included once', () => {
  const view = householdOverview(overviewFixture(), '2027-01', '2027-01-15');
  const rob = view.income.find(
    (p) => p.date === '2027-01-08' && p.person === 'Rob',
  );
  assert.equal(rob.total, 170000);
  assert.equal(rob.parts.length, 2);
  assert.equal(rob.expected, false);
  const ash = view.income.find(
    (p) => p.date === '2027-01-15' && p.person === 'Ashleigh',
  );
  assert.equal(ash.total, 207500);
  assert.equal(ash.expected, true);
  assert.equal(
    view.bills
      .find((b) => b.account === 'personal')
      .rows.filter((r) => r.name === 'Mortgage').length,
    1,
  );
  assert.equal(view.categorySummary.all.budget, 68000);
  assert.deepEqual(
    view.yoyItems.map((i) => [i.name, i.expected]),
    [['January birthdays', 3000]],
  );
  assert.equal(view.categories.find((b) => b.seasonal).weekly, null);
  assert.equal(
    view.categories.find((b) => b.id === 'food').weekly,
    Math.floor((35000 * 7) / 17),
  );
});
test('future opening rolls forward from current actual cash without replaying past budgets', () => {
  const m = overviewFixture();
  m.transactions.push({
    id: 'adjust',
    kind: 'adjustment',
    description: 'Reconcile',
    date: '2027-01-15',
    status: 'cleared',
    entries: [{ account: 'personal', amount: 1234 }],
  });
  const jan = householdOverview(m, '2027-01', '2027-01-15'),
    feb = householdOverview(m, '2027-02', '2027-01-15');
  assert.equal(jan.totals.adjustments, 1234);
  for (const a of jan.accounts)
    assert.equal(feb.accounts.find((x) => x.id === a.id).opening, a.ending);
  const historical = householdOverview(m, '2027-01', '2027-02-01');
  assert.equal(historical.past, true);
  assert.equal(historical.debtRoom, null);
  assert.equal(
    historical.accounts.find((a) => a.id === 'personal').ending,
    balances(m, '2027-01-31').personal,
  );
});
test('overdue bills and missing budgets remain explicit; unknown terms suppress advice in the UI', () => {
  const m = overviewFixture();
  m.schedules.push({
    id: 'phone',
    name: 'Phone',
    account: '717',
    amount: -11123,
    anchor: '2027-01-10',
    frequency: 'monthly',
    day: 10,
  });
  const view = householdOverview(m, '2027-01', '2027-01-15');
  assert.equal(view.overdue.length, 1);
  assert.equal(view.accounts.find((a) => a.id === '717').unresolved.length, 1);
  assert.equal(
    view.bills.find((b) => b.account === '717').rows[0].status,
    'Needs review',
  );
  delete m.budgets[0].monthly['2027-02'];
  const feb = householdOverview(m, '2027-02', '2027-01-15');
  assert.ok(feb.missing.length);
  assert.equal(feb.accounts[0].ending, null);
  assert.equal(feb.debtRoom, null);
});

test('owner payouts are household income, internal transfers stay neutral, and missed income needs review', () => {
  const m = overviewFixture();
  m.transactions.push({
    id: 'owner',
    description: 'Owner payout',
    funding: 'distribution',
    kind: 'transfer',
    date: '2027-01-14',
    status: 'cleared',
    entries: [
      { account: 'business', amount: -10000 },
      { account: 'personal', amount: 10000 },
    ],
  });
  const v = householdOverview(m, '2027-01', '2027-01-15');
  assert.equal(v.totals.income, 765000);
  assert.equal(v.totals.outflow, 119000);
  assert.equal(v.income.find((p) => p.person === 'Owner payout').total, 10000);
  m.transactions = m.transactions.filter((t) => t.id !== 'pay-main');
  const missing = householdOverview(m, '2027-01', '2027-01-15');
  assert.equal(missing.overdue[0].description, 'Rob main pay');
  assert.equal(
    missing.accounts.find((a) => a.id === 'personal').unresolved.length,
    1,
  );
  assert.equal(missing.debtRoom, null);
});
