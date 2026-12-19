import {
  addDays,
  balances,
  balanceUnknownAt,
  forecastEnd,
  occurrences,
} from './money-engine.mjs';
import {
  budgetMonth,
  budgetTiming,
  categoryBudgetSummary,
  monthBounds,
  seasonalMonth,
  shiftMonth,
} from './money-budget.mjs';
import { planningSnapshot } from './money-insights.mjs';
import { planningForecast } from './money-planning.mjs';
import { horizonSummary } from './money-decisions.mjs';
import { focusCashAccount } from './money-focus.mjs';
import { incomingOwner } from './money-income.mjs';

const cashAmount = (event, ids) =>
  event.entries
    .filter((e) => ids.has(e.account))
    .reduce((n, e) => n + e.amount, 0);

// A read-only presentation of the existing ledger, budget and cash forecast.
// Card purchases remain in their categories; cash outflow counts their payments once.
export function householdOverview(model, month, asOf) {
  const isIncome = (event) =>
    (event.kind === 'income' || event.funding === 'distribution') &&
    incomingOwner(model, event) === 'household';
  const bounds = monthBounds(month),
    past = bounds.last < asOf,
    cash = model.accounts.filter(
      (a) => a.type === 'cash' && a.entity === 'household',
    ),
    cashIds = new Set(cash.map((a) => a.id)),
    end = [
      monthBounds(shiftMonth(month, 12)).last,
      forecastEnd(model.start),
    ].sort()[0],
    snapshot = past ? null : planningSnapshot(model, asOf),
    projection = snapshot ? planningForecast(snapshot, end) : null,
    days = projection?.days.filter((d) => d.date.startsWith(month)) || [],
    actual = model.transactions.filter(
      (t) => t.date.startsWith(month) && t.date <= asOf,
    ),
    future = days.flatMap((d) => d.events),
    events = [...actual, ...future],
    opening =
      month <= asOf.slice(0, 7)
        ? balances(model, addDays(bounds.first, -1))
        : days[0]?.opening || {},
    closing = past ? balances(model, bounds.last) : days.at(-1)?.closing || {},
    budget = budgetMonth(model, month, 'household', asOf),
    categorySummary = categoryBudgetSummary(budget.buckets, budget.outside),
    overdue = past
      ? []
      : occurrences(model, asOf).filter(
          (t) => t.date < asOf && t.entries.some((e) => cashIds.has(e.account)),
        );
  const totals = { income: 0, outflow: 0, adjustments: 0 };
  for (const event of events) {
    const amount = cashAmount(event, cashIds);
    if (isIncome(event)) totals.income += amount;
    else if (event.kind === 'adjustment') totals.adjustments += amount;
    else totals.outflow -= amount;
  }
  totals.net = totals.income - totals.outflow;

  const accountRows = cash.map((a) => ({
    ...a,
    opening: balanceUnknownAt(
      a,
      month <= asOf.slice(0, 7) ? asOf : bounds.first,
    )
      ? null
      : opening[a.id],
    ending:
      balanceUnknownAt(a, asOf) ||
      (projection?.incompleteFrom.household &&
        projection.incompleteFrom.household <= month)
        ? null
        : closing[a.id],
    current: balances(model, asOf)[a.id],
    unresolved: overdue.filter((t) =>
      t.entries.some((e) => e.account === a.id),
    ),
    points: days.map((d) => ({ date: d.date, value: d.closing[a.id] })),
  }));
  const incomeGroups = new Map();
  for (const t of events.filter(
    (t) => isIncome(t) && cashAmount(t, cashIds) > 0,
  )) {
    const source = model.schedules.find((s) =>
        t.scheduleKey?.startsWith(s.id + ':'),
      ),
      name = source?.name || t.description,
      person = /^rob\b/i.test(name)
        ? 'Rob'
        : /^ash(?:leigh)?\b/i.test(name)
          ? 'Ashleigh'
          : name,
      key = t.date + ':' + person;
    if (!incomeGroups.has(key))
      incomeGroups.set(key, {
        date: t.date,
        person,
        total: 0,
        parts: [],
        expected: false,
      });
    const group = incomeGroups.get(key);
    group.expected ||= ['forecast', 'plan'].includes(t.status);
    for (const e of t.entries.filter(
      (e) => cashIds.has(e.account) && e.amount > 0,
    )) {
      group.total += e.amount;
      const part = group.parts.find((p) => p.account === e.account);
      if (part) part.amount += e.amount;
      else
        group.parts.push({
          account: e.account,
          name: model.accounts.find((a) => a.id === e.account).name,
          amount: e.amount,
        });
    }
  }

  const bills = [],
    billIds = new Set();
  function addBill(t, unresolved = false) {
    if (billIds.has(t.id)) return;
    const outgoing = t.entries.find((e) => e.amount < 0);
    if (!outgoing) return;
    const account = model.accounts.find((a) => a.id === outgoing.account);
    if (account?.entity !== 'household') return;
    const transfer = t.kind === 'transfer',
      debt =
        transfer &&
        t.entries.some(
          (e) =>
            e.amount > 0 &&
            model.accounts.find((a) => a.id === e.account)?.type !== 'cash',
        ),
      target = transfer
        ? model.accounts.find(
            (a) => a.id === t.entries.find((e) => e.amount > 0)?.account,
          )
        : null;
    billIds.add(t.id);
    bills.push({
      id: t.id,
      event: t,
      date: t.date,
      name: t.description,
      account: account.id,
      accountName: account.name,
      amount: -outgoing.amount,
      transfer,
      debt,
      assumption: t.id.startsWith('payoff:'),
      target: target?.name,
      unresolved,
      status: unresolved
        ? 'Needs review'
        : ['forecast', 'plan'].includes(t.status)
          ? 'Expected'
          : t.status === 'pending'
            ? 'Pending'
            : 'Recorded',
    });
  }
  for (const t of events) {
    if (
      t.budgetReserve ||
      t.creditInterest ||
      t.kind === 'income' ||
      t.kind === 'adjustment' ||
      t.kind === 'refund'
    )
      continue;
    if (t.scheduleKey || t.kind === 'transfer') addBill(t);
  }
  for (const t of overdue.filter((t) => t.date.startsWith(month)))
    addBill(t, true);
  bills.sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name),
  );
  const groups = [...new Set(bills.map((b) => b.account))]
    .map((account) => ({
      account,
      name: model.accounts.find((a) => a.id === account).name,
      remaining: bills
        .filter((b) => b.account === account && b.status !== 'Recorded')
        .reduce((n, b) => n + b.amount, 0),
      rows: bills.filter((b) => b.account === account),
    }))
    .sort(
      (a, b) =>
        cash.findIndex((x) => x.id === a.account) -
        cash.findIndex((x) => x.id === b.account),
    );

  const guideStart = month > asOf.slice(0, 7) ? bounds.first : asOf,
    daysLeft = past
      ? 0
      : Math.max(
          1,
          Math.round(
            (Date.parse(bounds.last) - Date.parse(guideStart)) / 86400000,
          ) + 1,
        ),
    categories = budget.buckets.map((b) => {
      const timing = budgetTiming(model, b, month),
        dated =
          timing.mode === 'date' ||
          timing.mode === 'month-end' ||
          b.seasonal ||
          !!b.oneTimeMonth;
      return {
        ...b,
        displayName: b.shortName || b.name,
        weekly:
          past || dated || b.remaining === null
            ? null
            : Math.floor(
                (Math.max(0, b.remaining) * Math.min(7, daysLeft)) / daysLeft,
              ),
        timing,
        dated,
        daysLeft,
      };
    }),
    main = focusCashAccount(model, 'household'),
    eligibility = model.planning?.debtFocus?.suggestExtraFrom,
    capacity =
      past || !projection || !main
        ? null
        : horizonSummary(snapshot, main.id, bounds.last, end, projection),
    creditWarnings =
      projection?.creditWarnings.filter((w) =>
        model.accounts.some(
          (a) => a.entity === 'household' && w.startsWith(a.name + ':'),
        ),
      ) || [],
    eligibleDebt = model.accounts
      .filter(
        (a) =>
          a.type === 'card' &&
          a.entity === 'household' &&
          !(model.planning?.debtFocus?.excludedCards || []).includes(a.id),
      )
      .reduce((n, a) => n + Math.max(0, -(closing[a.id] ?? 0)), 0),
    debtRoom =
      capacity?.complete &&
      !creditWarnings.length &&
      !overdue.some((t) => t.entries.some((e) => e.account === main?.id)) &&
      (!eligibility || bounds.last >= eligibility)
        ? Math.max(0, Math.min(eligibleDebt, capacity.headroom))
        : null,
    yoyItems = seasonalMonth(model, month, 'household').items.filter(
      (i) => i.expected !== 0,
    );
  return {
    month,
    asOf,
    past,
    partial: bounds.first < model.start,
    totals,
    accounts: accountRows,
    income: [...incomeGroups.values()].sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.person.localeCompare(b.person),
    ),
    bills: groups,
    categories,
    categorySummary,
    yoyItems,
    overdue,
    creditWarnings,
    debtRoom,
    capacity,
    eligibility,
    missing:
      projection?.issues.filter(
        (i) => i.entity === 'household' && i.month <= month,
      ) || [],
    snapshots: projection,
    mainAccount: main,
  };
}
