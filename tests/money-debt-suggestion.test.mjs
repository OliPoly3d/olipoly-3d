import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestedDebtPayment } from '../js/money-debt-suggestion.mjs';
import { planningForecast } from '../js/money-planning.mjs';
import { planningSnapshot } from '../js/money-insights.mjs';
import { verifyBalance } from '../js/money-confidence.mjs';

function fixture(){
 const monthly=Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+String(i+1).padStart(2,'0'),5000]));
 const m={version:1,start:'2027-01-01',accounts:[
  {id:'cash',name:'Operating checking',type:'cash',entity:'household',opening:100000,reserve:25000},
  {id:'card',name:'Personal debt',type:'card',entity:'household',opening:-50000,reserve:0,credit:{purchaseApr:0,mode:'fixed',paymentAmount:1000,scheduleId:'pay'}}
 ],transactions:[],schedules:[{id:'pay',name:'Card minimum',account:'cash',to:'card',amount:-1000,frequency:'monthly',day:6,anchor:'2027-01-06'}],budgets:[{id:'food',name:'Grocery',entity:'household',account:'cash',monthly}],seasonalItems:[],planning:{incomeFirst:true,debtFocus:{cashAccount:'cash',excludedCards:[],savingsAccounts:[],suggestExtraFrom:'2027-01-01'}}};
 return verifyBalance(m,{account:'cash',asOf:m.start,basis:'posted',bankBalance:100000});
}
function suggestion(m){return suggestedDebtPayment(m,m.start,planningForecast(planningSnapshot(m,m.start),'2027-12-31'));}

test('extra debt advice protects future budgets and minimums, uses operating cash only, and never reserves or schedules a payment',()=>{
 const m=fixture();m.accounts.push({id:'earmarked',name:'Earmarked savings',type:'cash',entity:'household',opening:10000000,reserve:0});
 const before=JSON.stringify(m),r=suggestion(m);
 assert.equal(r.amount,3000);assert.equal(r.reasons.length,0);assert.equal(JSON.stringify(m),before);
 const p=planningForecast(planningSnapshot(m,m.start),'2027-12-31');assert.equal(p.days.at(-1).closing.cash,28000);
 assert.equal(p.planned.some(t=>/suggest/i.test(t.description)),false);
});
test('unverified cash, over-budget spending, missing rates, and a future floor shortfall each suppress extra payment advice',()=>{
 const unchecked=fixture();unchecked.reconciliations=[];assert.equal(suggestion(unchecked).amount,0);assert.match(suggestion(unchecked).reasons.join(' '),/Verify/);
 let over=fixture();over.transactions.push({id:'shop',description:'Grocery purchase',kind:'expense',category:'Grocery',date:over.start,status:'cleared',entries:[{account:'cash',amount:-6000}]});over=verifyBalance(over,{account:'cash',asOf:over.start,basis:'posted',bankBalance:94000});
 assert.equal(suggestion(over).amount,0);assert.match(suggestion(over).reasons.join(' '),/over budget/);
 const unknown=fixture();unknown.accounts[1].credit.purchaseApr=null;assert.equal(suggestion(unknown).amount,0);assert.match(suggestion(unknown).reasons.join(' '),/interest/);
 const tight=fixture();tight.schedules.push({id:'repair',name:'Upcoming repair',account:'cash',amount:-5000,frequency:'monthly',day:2,anchor:'2027-01-02',end:'2027-01-02',oneTime:true});
 assert.equal(suggestion(tight).amount,0);assert.match(suggestion(tight).reasons.join(' '),/Upcoming cash/);
});
test('advice starts on the requested date and already-recorded extra payments reduce the next suggestion without duplicating spending',()=>{
 const m=fixture();assert.equal(suggestedDebtPayment(m,'2026-12-31',{}).starts,'2027-01-01');
 m.transactions.push({id:'actual-pay',description:'Actual card payment',date:m.start,kind:'transfer',status:'cleared',entries:[{account:'cash',amount:-2000},{account:'card',amount:2000}]});
 const verified=verifyBalance(m,{account:'cash',asOf:m.start,basis:'posted',bankBalance:98000}),r=suggestion(verified);
 assert.ok(r.amount<3000);assert.equal(r.reasons.length,0);
});
