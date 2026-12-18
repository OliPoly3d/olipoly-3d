import { addDays, balances, balanceUnknownAt } from './money-engine.mjs';
import { budgetMonth, categoryBudgetSummary } from './money-budget.mjs';
import { horizonSummary } from './money-decisions.mjs';
import { balanceFreshness } from './money-everyday.mjs';
import { focusCashAccount } from './money-focus.mjs';

// Advice only: never posts a reserve, transfers cash, or changes a card's payment plan.
export function suggestedDebtPayment(model, asOf, projection) {
  const settings = model.planning?.debtFocus;
  if (!settings?.suggestExtraFrom) return null;
  if (asOf < settings.suggestExtraFrom)
    return { amount: 0, starts: settings.suggestExtraFrom, reasons: ['Suggestions begin ' + settings.suggestExtraFrom + '. Funds stay in checking until you record a payment.'] };
  const account = focusCashAccount(model, 'household'),
    current = balances(model, asOf), excluded = new Set(settings.excludedCards || []),
    cards = model.accounts.filter(a => a.type === 'card' && a.entity === 'household' && !excluded.has(a.id)),
    owed = cards.reduce((sum, a) => sum + Math.max(0, -current[a.id]), 0),
    month = budgetMonth(model, asOf.slice(0, 7), 'household', asOf),
    budget = categoryBudgetSummary(month.buckets, month.outside).all,
    end = projection.days.at(-1)?.date || asOf,
    near = horizonSummary(model, account.id, asOf, [addDays(asOf, 90), end].sort()[0], projection),
    longer = horizonSummary(model, account.id, asOf, end, projection),
    reasons = [];
  if(cards.some(a=>balanceUnknownAt(a,asOf)))reasons.push('Confirm personal card balances.');
  if (!owed) reasons.push('No personal card debt to pay down.');
  if (!balanceFreshness(model, account.id, asOf).verified) reasons.push('Verify the current ' + account.name + ' balance.');
  if (budget.missing) reasons.push('Complete missing category targets.');
  else if (budget.remaining < 0) reasons.push('Combined monthly spending is over budget; review remaining needs first.');
  if (!near.complete || !longer.complete) reasons.push(near.reason || longer.reason);
  const reviewCards=cards.filter(a=>projection.creditWarnings.some(w=>w.startsWith(a.name+':')));
  if(reviewCards.length)reasons.push('Review interest or payment details for '+reviewCards.map(a=>a.name).join(', ')+'.');
  if (cards.some(a => current[a.id] < 0 && !model.schedules.some(s => s.id === a.credit?.scheduleId && s.enabled !== false && (!s.stoppedFrom || s.stoppedFrom > asOf))))
    reasons.push('Confirm a payment plan for every personal card with debt.');
  const headroom = Math.min(near.headroom, longer.headroom),
    amount = Math.max(0, Math.min(owed, headroom));
  if (headroom <= 0) reasons.push('Upcoming cash needs use the available room above your floor.');
  return {amount:reasons.length?0:amount, reasons:[...new Set(reasons)], end, floor:account.reserve || 0,
    budgetRemaining:budget.remaining, headroom};
}
