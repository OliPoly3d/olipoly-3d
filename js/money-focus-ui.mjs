import { addDays, forecastEnd } from './money-engine.mjs';
import { planningSnapshot } from './money-insights.mjs';
import { planningForecast } from './money-planning.mjs';
import { horizonSummary } from './money-decisions.mjs';
import { suggestedDebtPayment } from './money-debt-suggestion.mjs';
import { focusCashAccount, debtFocusSummary } from './money-focus.mjs';
import { lineChart, clearChart, formatMoney as money } from './money-charts.mjs';
const $=id=>document.getElementById(id), el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function renderDebtFocus(model, asOf, entity, {selectCredit, reconcile, openSavings, openPayoffSettings}) {
  const panel=$('debtFocusSection');
  panel.hidden=entity!=='household'||!model.planning?.debtFocus;
  if(panel.hidden)return;
  const end=[addDays(asOf,366),forecastEnd(model.start)].sort()[0],snap=planningSnapshot(model,asOf),p=planningForecast(snap,end),
    summary=debtFocusSummary(model,asOf,p),account=focusCashAccount(model,entity),
    cash=horizonSummary(snap,account.id,asOf,summary.end,p),suggestion=suggestedDebtPayment(model,asOf,p),metrics=$('debtFocusMetrics');
  metrics.replaceChildren();
  for(const [label,value,note,privateValue] of [
    ['Personal cards to pay down',summary.currentDebt,'Current recorded debt · includes pending',true],
    ['Personal savings',summary.currentSavings,'Includes savings earmarks; separate from checking',false],
    ['Lowest checking · next 12 months',cash.complete?cash.low:null,account.name+' · floor '+money(cash.floor)+(cash.complete?' · '+cash.date:' · '+cash.reason),false]
  ]){const card=el('div');card.className='metric';card.toggleAttribute('data-debt-private',privateValue);card.append(el('span',label),el('strong',value==null?'Needs review':money(value)),el('small',note));if(!privateValue&&label.startsWith('Lowest')&&cash.headroom<0)card.classList.add('low');metrics.append(card);}
  if(suggestion){const card=el('div');card.className='metric';card.setAttribute('data-debt-private','');card.append(el('span','Suggested extra credit payment'),el('strong',suggestion.starts?'From '+suggestion.starts:money(suggestion.amount)),el('small','Suggestion only · no cash earmarked or payment scheduled'));metrics.append(card);}
  $('debtSuggestionNote').textContent=suggestion?(suggestion.reasons.length?suggestion.reasons.join(' '):'Based on your combined monthly budget and upcoming cash needs through '+suggestion.end+'. Keeps your checking floor and dated buffers, existing card payments, remaining budgets, and planned Chase payoffs protected. Recheck before making a real payment.') : '';
  $('debtFocusNote').textContent='Paydown excludes your everyday Chase spending cards. When enabled, the Chase forecast assumes full payoff and a purchase grace period by month-end; record the real payments with Card payment. Savings remain separate. Projections follow your existing payment and savings plans; no extra payment has been scheduled.';
  const finish=summary.end;
  $('debtFocusProjection').textContent='Through '+finish+': personal card debt '+(summary.projectedDebt==null?'needs APR / balance review':money(summary.projectedDebt))+' · personal savings '+(summary.projectedSavings==null?'needs forecast review':money(summary.projectedSavings))+'. Checking room above the floor / dated buffers: '+(cash.complete?money(cash.headroom):'needs review')+'. This is a projection, not a verified extra-payment allowance.';
  lineChart($('debtFocusDebtChart'),[{label:'Personal card debt',points:summary.points.filter(x=>x.debtKnown).map(x=>({date:x.date,value:x.debt}))}],{title:'Personal card debt · current payment plan',projected:true});
  lineChart($('debtFocusSavingsChart'),[{label:'Personal savings',points:summary.savingsComplete?summary.points.map(x=>({date:x.date,value:x.savings})):[]}],{title:'Personal savings · current contribution plan',projected:true});
  const rows=$('debtFocusRows');rows.replaceChildren();
  for(const r of summary.cards){const row=el('div');row.className='debt-focus-row';const name=el('div');name.append(el('strong',r.account.name),el('small',r.promo?'Next promo end '+r.promo+(r.account.credit?.promoEndEstimated?' · estimated':''):'No upcoming promo date recorded'));const amount=el('div');amount.append(el('strong',r.balance==null?'Unknown':money(r.balance)),el('small',r.nextDate?'Next planned '+money(r.nextPayment)+' · '+r.nextDate:r.balance?'No payment scheduled':'No payment needed'));const edit=el('button','Terms / payment plan');edit.type='button';edit.onclick=()=>selectCredit(r.account.id);row.append(name,amount,edit);rows.append(row);}
  $('debtFocusCheckCash').onclick=()=>reconcile(account.id);
  $('debtFocusSavings').onclick=openSavings;
  $('debtFocusPayoffSettings').onclick=openPayoffSettings;
}
export function clearDebtFocus(){for(const id of ['debtFocusMetrics','debtFocusRows'])$(id)?.replaceChildren();for(const id of ['debtFocusDebtChart','debtFocusSavingsChart'])if($(id))clearChart($(id));for(const id of ['debtFocusNote','debtFocusProjection','debtSuggestionNote'])if($(id))$(id).textContent='';if($('debtFocusSection'))$('debtFocusSection').hidden=true;}
