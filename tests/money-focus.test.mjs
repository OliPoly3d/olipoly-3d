import test from 'node:test';
import assert from 'node:assert/strict';
import { balances, occurrences } from '../js/money-engine.mjs';
import { budgetMonth } from '../js/money-budget.mjs';
import { planningForecast } from '../js/money-planning.mjs';
import { focusCashAccount, debtFocusSummary } from '../js/money-focus.mjs';

function fixture(){return {version:1,start:'2026-12-01',accounts:[
  {id:'bank',name:'Operating checking',type:'cash',entity:'household',opening:100000,reserve:25000},
  {id:'save',name:'Personal savings',type:'cash',entity:'household',opening:20000,reserve:0},
  {id:'daily',name:'Everyday card',type:'card',entity:'household',opening:0,reserve:0,credit:{scheduleId:'paused',mode:'fixed',paymentAmount:0,purchaseApr:20,purchaseGrace:true}},
  {id:'debt',name:'Paydown card',type:'card',entity:'household',opening:-50000,reserve:0,credit:{purchaseApr:0}},
  {id:'business',name:'Business card',type:'card',entity:'business',opening:-70000,reserve:0,credit:{purchaseApr:0}},
  {id:'gift',name:'Christmas fund',type:'cash',entity:'household',opening:9000,reserve:0}
],transactions:[],schedules:[{id:'paused',name:'Paused payoff',account:'bank',to:'daily',amount:-10000,frequency:'monthly',day:4,anchor:'2026-12-01',enabled:false}],
budgets:[{id:'food',name:'Grocery',entity:'household',account:'bank',monthly:{'2026-12':20000}}],seasonalItems:[],planning:{cardPayoffs:[{card:'daily',from:'bank',enabled:true,start:'2026-12-18'}],debtFocus:{cashAccount:'bank',excludedCards:['daily'],savingsAccounts:['save']}}};}
const buy={id:'buy',description:'Groceries',date:'2026-12-18',kind:'expense',category:'Grocery',status:'pending',entries:[{account:'daily',amount:-10000}]};
test('a card purchase and its payment count as category spending once; forecast reserves the same cost once',()=>{
  const m=fixture();m.transactions.push(buy);const before=JSON.stringify(m);
  assert.equal(balances(m,'2026-12-18').bank,100000);
  assert.equal(balances(m,'2026-12-18').daily,-10000);
  assert.equal(budgetMonth(m,'2026-12','household','2026-12-18').buckets[0].spent,10000);
  const p=planningForecast(m,'2026-12-31');
  assert.equal(p.days.at(-1).closing.bank,80000);
  assert.equal(p.days.at(-1).closing.daily,0);
  assert.equal(p.planned.filter(t=>t.id.startsWith('payoff:')).length,1);
  assert.equal(JSON.stringify(m),before);
  m.transactions.push({id:'pay',description:'Card payment',date:'2026-12-19',kind:'transfer',status:'cleared',entries:[{account:'bank',amount:-10000},{account:'daily',amount:10000}]});
  assert.equal(balances(m,'2026-12-19').bank,90000);
  assert.equal(balances(m,'2026-12-19').daily,0);
  assert.equal(budgetMonth(m,'2026-12','household','2026-12-19').buckets[0].spent,10000);
  const q=planningForecast(m,'2026-12-31');
  assert.equal(q.days.at(-1).closing.bank,80000);
  assert.equal(q.planned.some(t=>t.id.startsWith('payoff:')),false);
});
test('turning off the payoff forecast carries the card balance and never changes current checking or category totals',()=>{
  const m=fixture();m.transactions.push(buy);m.planning.cardPayoffs[0].enabled=false;
  const p=planningForecast(m,'2026-12-31');
  assert.equal(p.days.at(-1).closing.bank,90000);
  assert.equal(p.days.at(-1).closing.daily,-10000);
  assert.equal(balances(m,'2026-12-18').bank,100000);
  assert.equal(budgetMonth(m,'2026-12','household','2026-12-18').buckets[0].spent,10000);
});
test('focus excludes everyday and business cards and earmarked cash, while summary cash stays pinned to checking',()=>{
  const m=fixture();m.transactions.push(buy);
  const p=planningForecast(m,'2026-12-31'),r=debtFocusSummary(m,'2026-12-18',p);
  assert.equal(focusCashAccount(m,'household','save').id,'bank');
  assert.deepEqual(r.cards.map(x=>x.account.id),['debt']);
  assert.equal(r.currentDebt,50000);assert.equal(r.currentSavings,20000);
  assert.equal(r.projectedDebt,50000);assert.equal(r.projectedSavings,20000);
  delete m.planning.debtFocus;
  assert.equal(focusCashAccount(m,'household','save').id,'save');
});
test('income effective changes preserve stipend rules and the separate loan-deduction rolloff',()=>{
  const m=fixture();m.schedules=[{id:'pay',name:'Pay',account:'bank',amount:100000,frequency:'biweekly',anchor:'2026-12-11',firstPayBonus:4000,overrides:{'2026-12-25':{amount:140000}},changes:[{date:'2027-01-01',amount:130000}]},{id:'rolloff',name:'Deduction ends',account:'bank',amount:48500,frequency:'biweekly',anchor:'2028-07-07'}];
  const pay=occurrences(m,'2028-07-21');
  assert.equal(pay.find(t=>t.scheduleKey==='pay:2026-12-25').entries[0].amount,140000);
  assert.equal(pay.find(t=>t.scheduleKey==='pay:2027-01-08').entries[0].amount,134000);
  assert.equal(pay.find(t=>t.scheduleKey==='pay:2027-01-22').entries[0].amount,130000);
  assert.equal(pay.find(t=>t.scheduleKey==='rolloff:2028-07-07').entries[0].amount,48500);
  assert.equal(pay.find(t=>t.scheduleKey==='pay:2028-07-07').entries[0].amount,134000);
});

test('the everyday-card payoff assumption suppresses purchase interest only while enabled without changing stored APRs',()=>{
 const m=fixture();m.transactions.push(buy);m.accounts.find(a=>a.id==='daily').credit.purchaseGrace=false;
 const before=JSON.stringify(m.accounts);
 const p=planningForecast(m,'2026-12-31');
 assert.equal(p.days.at(-1).closing.daily,0);
 assert.equal(p.planned.filter(t=>t.creditInterest&&t.entries.some(e=>e.account==='daily')).length,0);
 assert.equal(JSON.stringify(m.accounts),before);
 m.planning.cardPayoffs[0].enabled=false;
 const carry=planningForecast(m,'2026-12-31');
 assert.ok(carry.days.at(-1).closing.daily<-10000);
 assert.equal(budgetMonth(m,'2026-12','household','2026-12-18').buckets[0].spent,10000);
});
