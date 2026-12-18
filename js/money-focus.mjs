import { balances, balanceUnknownAt } from './money-engine.mjs';
import { monthBounds, shiftMonth } from './money-budget.mjs';

// Summary cash stays separate from the account selected for detailed exploration.
export function focusCashAccount(model, entity, selected) {
  const cash = model.accounts.filter(a => a.type === 'cash' && a.entity === entity);
  return cash.find(a => a.id === model.planning?.debtFocus?.cashAccount)
    || cash.find(a => a.id === selected) || cash[0];
}

export function debtFocusSummary(model, asOf, projection) {
  const config = model.planning?.debtFocus;
  if (!config) return null;
  const excluded = new Set(config.excludedCards || []),
    cards = model.accounts.filter(a => a.type === 'card' && a.entity === 'household' && !excluded.has(a.id)),
    savings = model.accounts.filter(a => a.type === 'cash' && a.entity === 'household' && (config.savingsAccounts || []).includes(a.id)),
    current = balances(model, asOf),
    debt = values => cards.reduce((n, a) => n + Math.max(0, -values[a.id]), 0),
    saved = values => savings.reduce((n, a) => n + values[a.id], 0),
    end = [monthBounds(shiftMonth(asOf.slice(0, 7), 11)).last, projection.days.at(-1)?.date || asOf].sort()[0],
    days = projection.days.filter(d => d.date >= asOf && d.date <= end),
    knownDebt = cards.every(a => !balanceUnknownAt(a, asOf)),
    knownSavings = savings.every(a => !balanceUnknownAt(a, asOf)),
    complete = knownDebt && !days.some(d => cards.some(a => d.credit?.[a.id]?.missingFrom)),
    savingsComplete = knownSavings && !(projection.incompleteFrom.household && projection.incompleteFrom.household <= end.slice(0, 7)),
    points = [{date: asOf, debt: debt(current), debtKnown:knownDebt, savings: saved(current)}];
  for (const d of days) if (d.date === monthBounds(d.date.slice(0, 7)).last && d.date > asOf)
    points.push({date:d.date, debt:debt(d.closing), debtKnown:knownDebt&&!cards.some(a=>d.credit?.[a.id]?.missingFrom), savings:saved(d.closing)});
  const rows = cards.map(a => {
    const payments = days.flatMap(d => d.events).filter(t => (t.date>asOf||['forecast','plan','pending'].includes(t.status)) && t.kind === 'transfer' && t.entries.some(e => e.account === a.id && e.amount > 0)),
      next = payments[0],
      promos = [...new Set([a.credit?.promoEnd, a.credit?.purchasePromoEnd].filter(date => date && date >= asOf))].sort();
    return {account:a, balance:balanceUnknownAt(a,asOf)?null:Math.max(0,-current[a.id]),
      nextDate:next?.date, nextPayment:next?.entries.filter(e=>e.account===a.id).reduce((n,e)=>n+e.amount,0), promo:promos[0]};
  }).sort((a,b)=>(b.balance||0)-(a.balance||0));
  return {cards:rows, currentDebt:knownDebt?debt(current):null, currentSavings:knownSavings?saved(current):null,
    projectedDebt:complete?points.at(-1).debt:null, projectedSavings:savingsComplete?points.at(-1).savings:null,
    complete, savingsComplete, points, end, savings, excluded:[...excluded]};
}
