import {balanceUnknownAt,cents,balances,occurrences,forecastEnd,forecastMonths} from './money-engine.mjs';
import {sectionPreview,revealSection} from './money-sections.mjs';
import {monthBounds,shiftMonth,weeklyDates,addOneTimeBudget} from './money-budget.mjs';
import {planningForecast} from './money-planning.mjs';
import {installPaymentPlan,transferScenario,promoSummary,transferFeeAt,addMonthlyCardMinimum,hasCardPaymentSchedule} from './money-credit.mjs';
import {resetBaseline,annualSummary,currentInventory,planningSnapshot} from './money-insights.mjs';
import {setLoanDetails} from './money-loans.mjs';
const $=id=>document.getElementById(id),money=n=>n==null?'Unknown':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function cell(row,text){const td=el('td');if(text instanceof Node)td.append(text);else td.textContent=text;row.append(td);return td;}
function number(value,label,{min,step='0.01'}={}){const input=el('input');input.type='number';input.step=step;input.inputMode='decimal';input.value=value??'';input.setAttribute('aria-label',label);if(min!==undefined)input.min=min;return input;}
function options(select,items,value){select.replaceChildren();for(const [id,label] of items){const o=el('option',label);o.value=id;select.append(o);}if(items.some(([id])=>id===value))select.value=value;}
function lineChart(target,rows,key,label){
 target.replaceChildren();if(!rows.length)return;
 const vals=rows.map(r=>r[key]),min=Math.min(0,...vals),max=Math.max(1,...vals),span=max-min;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 620 210');svg.setAttribute('role','img');svg.setAttribute('aria-label',label+'; '+rows.map((r,i)=>r.month+': '+money(vals[i])).join('; '));
 const path=document.createElementNS(svg.namespaceURI,'polyline');path.setAttribute('class','balance-line');path.setAttribute('points',vals.map((v,i)=>(65+i/Math.max(1,vals.length-1)*535)+','+(175-(v-min)/span*145)).join(' '));svg.append(path);
 for(const [x,y,text] of [[4,30,money(max)],[4,178,money(min)],[65,202,rows[0].month],[535,202,rows.at(-1).month]]){const t=document.createElementNS(svg.namespaceURI,'text');t.setAttribute('x',x);t.setAttribute('y',y);t.textContent=text;svg.append(t);}target.append(svg);
}
export function setupWorkbench({getDraft,updateDraft,today,message,action}){
 let scenario=null,baselineCandidate=null,weeklyKey='',scenarioEdits=new Map();
 const run=fn=>{try{fn();}catch(e){message(e.message);}};
 const endFor=m=>forecastEnd(m.start);
 const paymentForm=$('monthlyCardPaymentForm'),paymentEntry=$('monthlyCardPaymentEntry'),paymentError=$('monthlyCardPaymentError');
 function resetMonthlyCardPayment(){
  paymentForm.reset();paymentEntry.open=false;paymentError.textContent='';paymentError.hidden=true;
 }
 function renderMonthlyCardPayment(m){
  const entity=$('budgetEntity').value,{card,from,firstDue}=paymentForm.elements;
  const cards=m.accounts.filter(a=>a.type==='card'&&a.entity===entity&&!hasCardPaymentSchedule(m,a));
  const cash=m.accounts.filter(a=>a.type==='cash'&&a.entity===entity);
  const oldCard=card.value;
  options(card,[['','Choose a card'],...cards.map(a=>[a.id,a.name])],oldCard);
  options(from,[['','Choose a cash account'],...cash.map(a=>[a.id,a.name])],from.value);
  if(oldCard&&!card.value){paymentForm.elements.amount.value='';firstDue.value='';}
  firstDue.min=today()<m.start?m.start:today();firstDue.max=endFor(m);
  paymentForm.hidden=!cards.length||!cash.length;
  $('monthlyCardPaymentEmpty').hidden=!paymentForm.hidden;
 }
 paymentForm.elements.card.onchange=()=>{
  const minimum=getDraft()?.accounts.find(a=>a.id===paymentForm.elements.card.value)?.credit?.minimum;
  paymentForm.elements.amount.value=minimum>0?(minimum/100).toFixed(2):'';
  paymentError.hidden=true;
 };
 $('cancelMonthlyCardPayment').onclick=resetMonthlyCardPayment;
 document.addEventListener('money-privacy-changed',e=>{if(e.detail.hidden)resetMonthlyCardPayment();});
 paymentForm.onsubmit=e=>{
  e.preventDefault();paymentError.hidden=true;
  if(!getDraft()||$('app').dataset.debtHidden==='true')return;
  try{
   const f=new FormData(paymentForm),firstDue=f.get('firstDue');
   updateDraft(m=>addMonthlyCardMinimum(m,{card:f.get('card'),from:f.get('from'),amount:cents(f.get('amount')),firstDue,asOf:today()}));
   resetMonthlyCardPayment();message('Monthly card minimum added to the forecast preview. Save changes keeps it. No payment was sent.');
  }catch(error){paymentError.textContent=error.message;paymentError.hidden=false;}
 };
 function clear(){resetMonthlyCardPayment();paymentForm.elements.card.replaceChildren();paymentForm.elements.from.replaceChildren();for(const id of ['creditSection','annualSection','openingSection'])sectionPreview(id,'');scenario=null;scenarioEdits.clear();baselineCandidate=null;weeklyKey='';for(const id of ['creditInventory','promoAlerts','annualMetrics','annualRows','annualCashChart','annualDebtChart','scenarioRows','scenarioMetrics','scenarioCashChart','scenarioDebtChart','openingRows','openingIncluded'])$(id).replaceChildren();for(const id of ['annualNote','scenarioNote','baselineReview','weeklyDatesNote'])$(id).textContent='';$('baselineReview').hidden=true;$('baselineApply').hidden=true;$('creditTerms').reset();$('scenarioForm').reset();$('transferForm').reset();$('creditSelect').replaceChildren();$('annualYear').replaceChildren();$('baselineDate').value='';$('creditTermsNote').textContent='';$('weeklyBudgetCategory').replaceChildren();$('oneTimeFunding').replaceChildren();$('scenarioForm').elements.from.replaceChildren();$('transferForm').elements.from.replaceChildren();$('transferForm').elements.to.replaceChildren();}
 function selectCredit(id){$('creditSelect').value=id;fillCredit();revealSection($('creditTerms'));$('creditSection').scrollIntoView({behavior:'smooth'});}
 function syncPaymentMode(){
  const f=$('scenarioForm'),fixed=f.elements.mode.value==='fixed';
  $('fixedPaymentLabel').hidden=!fixed;f.elements.amount.disabled=!fixed;
  $('percentagePaymentNote').hidden=f.elements.mode.value!=='percent';
 }
 $('scenarioForm').elements.mode.onchange=syncPaymentMode;
 function fillCredit(){
  const m=getDraft(),a=m?.accounts.find(a=>a.id===$('creditSelect').value);if(!a)return;
  const c=a.credit||{},principal=a.principalSnapshots?.at(-1),f=$('creditTerms');
  $('loanDetails').hidden=a.type!=='loan';for(const key of ['currentPrincipal','principalAsOf','finalPaymentDate'])f.elements[key].disabled=a.type!=='loan';
  f.elements.currentPrincipal.value=principal?(Math.max(0,-principal.balance)/100).toFixed(2):'';f.elements.principalAsOf.value=principal?.date||today();f.elements.principalAsOf.max=today();f.elements.principalAsOf.min=m.start;f.elements.finalPaymentDate.value=c.finalPaymentDate||'';const feeChange=c.transferFeeChanges?.at(-1);f.elements.transferFeeChangeDate.value=feeChange?.date||'';f.elements.transferFeeAfter.value=feeChange?.percent??'';
  for(const key of ['purchaseApr','purchasePromoApr','purchasePromoEnd','promoApr','postPromoApr','promoStart','promoEnd','minimumAsOf','transferDeadline','transferFeePercent','termsNotes'])f.elements[key].value=c[key]??'';
  f.elements.promoBalance.value=c.promoBalance===undefined?'':(c.promoBalance/100).toFixed(2);f.elements.minimum.value=c.minimum==null?'':(c.minimum/100).toFixed(2);f.elements.dueDay.value=c.dueDay??'';f.elements.warnDays.value=c.warnDays??180;f.elements.promoScope.value=c.promoScope||'balance_transfer';
  f.elements.termsProvisional.checked=c.termsProvisional===true;f.elements.promoEndEstimated.checked=c.promoEndEstimated===true;f.elements.purchaseGrace.checked=c.purchaseGrace===true;f.elements.purchaseGrace.disabled=a.type!=='card';
  $('creditTermsNote').textContent=a.type==='loan'?'Enter principal with its balance date below. A payoff quote is a separate reference amount. Updating current principal preserves earlier cash transactions. Final payments include estimated remaining principal and accrued interest; confirm the lender’s final amount.':'Blank APR means unknown. Promotional portion is measured at the opening date '+m.start+'; recorded payments reduce it in forecasts. Rates are planning assumptions, not statement calculations.';
  const s=m.schedules.find(s=>s.id===c.scheduleId||s.id===c.referenceScheduleId)||m.schedules.find(s=>s.to===a.id),p=$('scenarioForm'),saved=scenarioEdits.get(a.id),common=[...scenarioEdits.values()][0];
  p.elements.balance.value=balanceUnknownAt(a,today())?'':(Math.max(0,-balances(m,today())[a.id])/100).toFixed(2);p.elements.mode.value=c.mode||(m.planning?.cardPayoffs?.some(p=>p.card===a.id&&p.enabled!==false)?'full':'fixed');p.elements.amount.value=((c.paymentAmount??Math.abs(s?.amount||0))/100).toFixed(2);p.elements.day.value=c.dueDay||s?.day||'';p.elements.asOf.value=today()<m.start?m.start:today();
  p.elements.end.min=p.elements.asOf.value.slice(0,7);p.elements.end.max=endFor(m).slice(0,7);p.elements.end.value=shiftMonth(p.elements.asOf.value.slice(0,7),11)<p.elements.end.max?shiftMonth(p.elements.asOf.value.slice(0,7),11):p.elements.end.max;
  options(p.elements.from,m.accounts.filter(a=>a.type==='cash').map(a=>[a.id,a.name]),s?.account||m.accounts.find(x=>x.type==='cash'&&x.entity===a.entity)?.id);
  p.elements.reserve.value=((m.accounts.find(a=>a.id===p.elements.from.value)?.reserve||0)/100).toFixed(2);
  if(common){p.elements.asOf.value=common.asOf;p.elements.end.value=common.end;}
  if(saved){for(const key of ['mode','day','from','asOf','end'])p.elements[key].value=saved[key];p.elements.balance.value=(saved.balance/100).toFixed(2);p.elements.amount.value=(saved.amount/100).toFixed(2);p.elements.reserve.value=(saved.reserve/100).toFixed(2);}
  p.elements.mode.querySelector('[value=percent]').disabled=a.type!=='card';syncPaymentMode();
  $('scenarioRows').replaceChildren();for(let i=0;i<forecastMonths;i++){const month=shiftMonth(p.elements.asOf.value.slice(0,7),i);if(month>endFor(m).slice(0,7))break;const row=el('tr');cell(row,month);const input=number(null,'Payment for '+month,{min:0});input.dataset.paymentMonth=month;input.placeholder=p.elements.mode.value==='full'?'Full balance':'Use default';cell(row,input);$('scenarioRows').append(row);}
  if(saved)for(const input of document.querySelectorAll('[data-payment-month]'))if(Object.hasOwn(saved.monthly,input.dataset.paymentMonth))input.value=(saved.monthly[input.dataset.paymentMonth]/100).toFixed(2);
  scenario=null;$('scenarioApply').disabled=true;$('scenarioApply').dataset.disabled='true';for(const id of ['scenarioMetrics','scenarioCashChart','scenarioDebtChart'])$(id).replaceChildren();$('scenarioNote').textContent='Preview changes here first. '+scenarioEdits.size+' account scenarios retained. Apply payment plans copies all included payment choices into the monthly budget preview; hypothetical balances and transfers stay in this sandbox.';
 }
 function renderAnnual(model,projection){
  const year=Number($('annualYear').value),entity=$('budgetEntity').value,summary=annualSummary(model,projection,year,entity);sectionPreview('annualSection',year+' · Ending cash '+(summary.complete?money(summary.cash):'Incomplete')+' · Spending '+(summary.complete?money(summary.spending):'Incomplete'));$('annualMetrics').replaceChildren();
  for(const [label,value] of [['Expected income',summary.income],['Expected spending',summary.complete?summary.spending:null],['Ending cash · all accounts',summary.complete?summary.cash:null],['Ending card debt',summary.cardComplete?summary.cardDebt:null],['Debt payments',summary.payments],['Estimated interest',summary.debtComplete?summary.interest:null]]){const card=el('div',undefined,'metric');card.toggleAttribute('data-debt-private',['Ending card debt','Debt payments','Estimated interest'].includes(label));card.append(el('span',label),el('strong',value===null?'Incomplete':money(value)));$('annualMetrics').append(card);}
  $('annualNote').textContent=(summary.partial?'Partial year: '+(summary.first||'no dates')+' through '+(summary.last||'no dates')+'. ':'Full calendar year. ')+(summary.complete?'':'Missing category budgets make cash projections incomplete. ')+(summary.debtComplete?'':'Missing APRs or loan principal make debt and interest totals incomplete. ')+'Projected totals include the current plan preview. Debt payments are transfers, not additional spending. Cash includes savings and earmarked accounts; it is not all spendable cash. Other assets and unlisted loans are excluded.';
  $('annualRows').replaceChildren();for(const m of summary.rows){const row=el('tr');[m.month,money(m.income),m.complete?money(m.spending):'Incomplete',money(m.payments),m.complete?money(m.cash):'Incomplete',m.cardComplete?money(m.cardDebt):'Incomplete'].forEach((v,i)=>cell(row,v).toggleAttribute('data-debt-private',[3,5].includes(i)));$('annualRows').append(row);}
  if(summary.complete)lineChart($('annualCashChart'),summary.rows,'cash','Projected total cash');else $('annualCashChart').replaceChildren(el('p','Complete the missing category budgets to show cash projections.','notice'));
  const knownCards=summary.rows.every(r=>projection.days.filter(d=>d.date.startsWith(r.month)).every(d=>model.accounts.filter(a=>a.entity===entity&&a.type==='card').every(a=>!a.balanceUnknown&&!d.credit?.[a.id]?.missingFrom)));
  if(knownCards)lineChart($('annualDebtChart'),summary.rows,'cardDebt','Projected credit card debt');else $('annualDebtChart').replaceChildren(el('p','Enter missing card APRs to show a complete debt curve.','notice'));
 }
 function render(model){
  renderMonthlyCardPayment(model);
  if(!model)return;if(scenario||scenarioEdits.size){for(const id of ['scenarioMetrics','scenarioCashChart','scenarioDebtChart'])$(id).replaceChildren();$('scenarioNote').textContent='The plan preview changed. Preview the sandbox again to refresh the comparison.';}baselineCandidate=null;$('baselineApply').hidden=true;$('baselineReview').hidden=true;scenario=null;scenarioEdits.clear();$('scenarioApply').disabled=true;$('scenarioApply').dataset.disabled='true';const inventory=currentInventory(model,today()),selection=$('creditSelect').value;
  $('creditInventory').replaceChildren();for(const a of inventory){const row=el('tr'),name=el('div');name.append(el('strong',a.name));if(a.credit?.payoffQuote!=null)name.append(el('small','Payoff quote '+money(a.credit.payoffQuote)+' · principal '+(balanceUnknownAt(a,today())?'unknown':'tracked separately')));cell(row,name);cell(row,a.entity);cell(row,money(a.balance));cell(row,money(a.credit?.minimum));cell(row,a.credit?.dueDay?'Day '+a.credit.dueDay:'Unknown');cell(row,a.credit?.purchaseApr==null?'Unknown':a.credit.purchaseApr+'%');const c=a.credit||{},terms=[];if(c.purchasePromoEnd)terms.push('Purchases '+c.purchasePromoApr+'% until '+c.purchasePromoEnd);if(c.promoEnd)terms.push('Balance '+(c.promoApr==null?'Unknown':c.promoApr+'%')+' until '+c.promoEnd);if(c.transferDeadline)terms.push('Transfer by '+c.transferDeadline+' · fee '+(c.transferFeePercent==null?'unknown':c.transferFeePercent+'%'));for(const change of c.transferFeeChanges||[])terms.push('Fee '+change.percent+'% from '+change.date);if(c.termsProvisional)terms.push('Provisional');if(c.termsNotes)terms.push(c.termsNotes);cell(row,terms.join(' · ')||'No promo entered');const edit=el('button','Terms / plan');edit.onclick=()=>selectCredit(a.id);cell(row,edit);$('creditInventory').append(row);}
  options($('creditSelect'),inventory.map(a=>[a.id,a.name]),selection);
  const year=$('annualYear').value,first=Number(model.start.slice(0,4)),last=Number(endFor(model).slice(0,4));options($('annualYear'),Array.from({length:last-first+1},(_,i)=>[String(first+i),String(first+i)]),year);
  const selectedInventory=inventory.filter(a=>a.entity===$('budgetEntity').value),cards=selectedInventory.filter(a=>a.type==='card'),promoDates=cards.flatMap(a=>[a.credit?.promoEnd,a.credit?.purchasePromoEnd]).filter(d=>d&&d>=today()).sort();
  const pendingTerms=cards.filter(a=>a.credit?.termsProvisional||a.credit?.purchaseApr==null).length,expired=cards.filter(a=>a.balance>0&&a.credit?.promoEnd&&a.credit.promoEnd<today()).length;
  sectionPreview('creditSection',cards.length+' cards · Owed '+money(cards.reduce((n,a)=>n+(a.balance||0),0))+(promoDates.length?' · Next promo '+promoDates[0]:'')+(pendingTerms?' · '+pendingTerms+' terms pending':'')+(expired?' · '+expired+' expired promos':'')+(selectedInventory.some(a=>balanceUnknownAt(a,today()))?' · Loan principal pending':''));
  sectionPreview('openingSection','Snapshot '+model.start+' · '+model.accounts.length+' accounts');
  const projection=planningForecast(model,endFor(model));renderAnnual(model,projection);
  $('promoAlerts').replaceChildren();for(const a of inventory.filter(a=>a.entity===$('budgetEntity').value&&a.credit?.promoEnd)){const p=promoSummary(model,a,today(),projection),div=el('div',undefined,p.urgent?'notice':'help');div.append(el('strong',a.name+' · promo '+(p.days<0?'expired '+(-p.days)+' days ago':'ends in '+p.days+' days')+' ('+a.credit.promoEnd+')'));div.append(el('p','Projected promotional balance at expiration: '+money(p.remaining)+'. '+(p.target===null?'No remaining due dates before expiration.':'Principal-only target: '+money(p.target)+' per remaining due date ('+p.opportunities+').')+' Latest minimum '+money(a.credit.minimum)+'.'));$('promoAlerts').append(div);}
  for(const a of inventory.filter(a=>a.entity===$('budgetEntity').value)){
   const c=a.credit||{};
   if(c.purchasePromoEnd){const days=Math.ceil((Date.parse(c.purchasePromoEnd)-Date.parse(today()))/86400000),div=el('div',undefined,days<=(c.warnDays??180)?'notice':'help');div.append(el('strong',a.name+' · purchase promotion '+(days<0?'expired':'ends')+' '+c.purchasePromoEnd),el('p',c.purchasePromoApr+'% on purchases through that date; then '+(c.purchaseApr==null?'regular purchase APR unknown':c.purchaseApr+'%')+'.'));$('promoAlerts').append(div);}
   if(c.termsProvisional||c.transferDeadline||c.termsNotes)$('promoAlerts').append(el('p',a.name+': '+(c.termsProvisional?'Provisional assumptions. ':'')+(c.transferDeadline?'Promotional transfers must be processed by '+c.transferDeadline+'. Transfer fee '+(c.transferFeePercent==null?'unknown — enter an explicit assumption in the sandbox':c.transferFeePercent+'%')+'. ':'')+(c.termsNotes||''),'notice'));
  }
  if(projection.creditWarnings.length)$('promoAlerts').append(el('p',projection.creditWarnings.join(' · '),'notice'));
  if(!selection||!inventory.some(a=>a.id===selection))fillCredit();
  const oldTransferFrom=$('transferForm').elements.from.value,oldTransferTo=$('transferForm').elements.to.value;for(const key of ['from','to'])options($('transferForm').elements[key],inventory.map(a=>[a.id,a.name]),key==='from'?oldTransferFrom:oldTransferTo);
  if(oldTransferTo!==$('transferForm').elements.to.value)fillTransferFee();
  renderOpening(model);
  const entity=$('budgetEntity').value,month=$('budgetMonth').value;
  options($('oneTimeFunding'),model.accounts.filter(a=>a.type==='cash'&&a.entity===entity).map(a=>[a.id,a.name]),$('oneTimeFunding').value);
  options($('weeklyBudgetCategory'),(model.budgets||[]).filter(b=>b.entity===entity&&!b.oneTimeMonth&&!b.seasonal).map(b=>[b.id,b.shortName||b.name]),$('weeklyBudgetCategory').value);
  $('oneTimeMonthNote').textContent='Adds a separate category for '+month+' only. Choose that category when recording purchases.';
  if(weeklyKey!==month+':'+entity){weeklyKey=month+':'+entity;updateWeekly();}
 }
 function renderOpening(model){
  const f=$('baselineDate');if(!f.value||f.value<model.start)f.value=model.start;f.min=model.start;
  $('openingRows').replaceChildren();for(const a of model.accounts){const row=el('tr');cell(row,a.name);cell(row,a.type==='cash'?'Cash':'Amount owed');const value=a.balanceUnknown?null:(a.type==='cash'?a.opening:-a.opening)/100;const input=number(value,'New opening balance for '+a.name);input.dataset.openingId=a.id;input.placeholder=a.type==='loan'?'Unknown principal':'Required';cell(row,input);cell(row,a.openingSource||a.balanceBasis||'');$('openingRows').append(row);}
  renderIncluded();
 }
 function renderIncluded(){const m=getDraft();if(!m||!$('baselineDate').value)return;$('openingIncluded').replaceChildren();for(const t of occurrences({...m,start:$('baselineDate').value,transactions:[]},$('baselineDate').value).filter(t=>t.date===$('baselineDate').value)){const label=el('label',undefined,'check-label'),check=el('input');check.type='checkbox';check.value=t.scheduleKey;label.append(check,document.createTextNode(t.description+' · '+money(Math.abs(t.entries[0].amount))+' already included in these opening balances'));$('openingIncluded').append(label);}}
 $('baselineDate').onchange=()=>run(renderIncluded);
 $('creditSelect').onchange=fillCredit;
 $('annualYear').onchange=()=>run(()=>renderAnnual(getDraft(),planningForecast(getDraft(),endFor(getDraft()))));
 $('creditTerms').onsubmit=e=>{e.preventDefault();run(()=>{
  const f=new FormData(e.target),id=$('creditSelect').value;
  updateDraft(next=>{const a=next.accounts.find(a=>a.id===id),c={...a.credit};for(const k of ['purchaseApr','purchasePromoApr','promoApr','postPromoApr','transferFeePercent'])c[k]=f.get(k)===''?null:Number(f.get(k));for(const k of ['promoBalance','minimum'])c[k]=f.get(k)===''?(k==='promoBalance'?0:null):cents(f.get(k));for(const k of ['promoStart','purchasePromoEnd','transferDeadline'])c[k]=f.get(k)||null;c.termsNotes=String(f.get('termsNotes')||'').trim();c.termsProvisional=f.has('termsProvisional');c.promoEndEstimated=f.has('promoEndEstimated');c.promoEnd=f.get('promoEnd')||null;c.minimumAsOf=f.get('minimumAsOf')||null;c.promoScope=f.get('promoScope');c.dueDay=f.get('dueDay')===''?null:Number(f.get('dueDay'));c.warnDays=Number(f.get('warnDays'));c.purchaseGrace=f.has('purchaseGrace');if(c.promoBalance>Math.max(0,-a.opening))throw Error('Promotional portion cannot exceed opening debt.');if(f.get('transferFeeChangeDate')||f.get('transferFeeAfter')){if(!f.get('transferFeeChangeDate')||f.get('transferFeeAfter')==='')throw Error('Enter both a future fee date and percentage.');c.transferFeeChanges=[{date:f.get('transferFeeChangeDate'),percent:Number(f.get('transferFeeAfter'))}];}else delete c.transferFeeChanges;a.credit=c;if(a.type==='loan'){if(f.get('currentPrincipal')!==''){const asOf=f.get('principalAsOf');if(asOf>today())throw Error('Use today or an earlier principal balance date.');return setLoanDetails(next,id,{principal:cents(f.get('currentPrincipal')),asOf,apr:c.purchaseApr,finalPaymentDate:f.get('finalPaymentDate')});}c.finalPaymentDate=f.get('finalPaymentDate')||null;const schedule=next.schedules.find(s=>s.id===c.scheduleId||s.id===c.referenceScheduleId);if(schedule&&c.finalPaymentDate)schedule.end=c.finalPaymentDate;}return next;});fillCredit();message('Terms updated in the preview. Save changes keeps them.');
 });};
 function scenarioInputs(){const f=new FormData($('scenarioForm')),id=$('creditSelect').value,monthly={};for(const input of document.querySelectorAll('[data-payment-month]'))if(input.value!=='')monthly[input.dataset.paymentMonth]=cents(input.value);if(f.get('balance')==='')throw Error('Enter a scenario principal balance first.');if(f.get('end')<f.get('asOf').slice(0,7)||f.get('end')>endFor(getDraft()).slice(0,7))throw Error('Choose a scenario end month within the available horizon.');const reserve=cents(f.get('reserve'));if(reserve<0)throw Error('Cash reserve must be nonnegative.');return {id,balance:cents(f.get('balance')),mode:f.get('mode'),amount:f.get('mode')==='fixed'?cents(f.get('amount')):0,day:Number(f.get('day')),from:f.get('from'),asOf:f.get('asOf'),end:f.get('end'),reserve,monthly};}
 function drawScenario(values,transfer=null){
  const combined=new Map(scenarioEdits);combined.set(values.id,values);if([...combined.values()].some(v=>v.asOf!==values.asOf||v.end!==values.end))throw Error('Use the same start and end dates for all account scenarios, or Reset sandbox to begin a different comparison.');
  const base=getDraft(),current=planningSnapshot(base,values.asOf),end=monthBounds(values.end).last,before=planningForecast(current,end);
  let trial=planningSnapshot(base,values.asOf,Object.fromEntries([...combined.values()].map(v=>[v.id,v.balance])));if(transfer)trial=transferScenario(trial,...transfer);
  for(const v of combined.values())trial=installPaymentPlan(trial,v.id,v);const after=planningForecast(trial,end),cash=values.from;
  const last=after.days.at(-1),old=before.days.at(-1),low=Math.min(...after.days.map(d=>d.low[cash])),account=base.accounts.find(a=>a.id===cash),creditMissing=last.credit?.[values.id]?.missingFrom,reserve=Math.max(...[...combined.values()].filter(v=>v.from===cash).map(v=>v.reserve));
  $('scenarioMetrics').replaceChildren();for(const [label,value] of [['Ending '+account.name,after.incompleteFrom[account.entity]?null:last.closing[cash]],['Lowest '+account.name,after.incompleteFrom[account.entity]?null:low],['Ending selected debt',creditMissing?null:Math.max(0,-last.closing[values.id])]]){const card=el('div',undefined,'metric');card.append(el('span',label),el('strong',value==null?'Incomplete':money(value),value!=null&&value<reserve?'low':''));$('scenarioMetrics').append(card);}
  const estimatedInterest=last.credit?.[values.id]?.interest||0,previousInterest=old.credit?.[values.id]?.interest||0;
  const interestCard=el('div',undefined,'metric');interestCard.append(el('span','Selected account · estimated interest'),el('strong',creditMissing?'Incomplete':money(estimatedInterest)));$('scenarioMetrics').append(interestCard);
  const payoff=after.days.find(d=>d.closing[values.id]>=0),payoffCard=el('div',undefined,'metric');payoffCard.append(el('span','Selected account · first projected $0'),el('strong',creditMissing?'Incomplete':payoff?.date||'After this horizon'));$('scenarioMetrics').append(payoffCard);
  const cashRows=[...new Set(after.days.map(d=>d.date.slice(0,7)))].map(month=>{const d=after.days.filter(d=>d.date.startsWith(month)).at(-1);return {month,cash:d.closing[cash],debt:Math.max(0,-d.closing[values.id])};});
  if(!after.incompleteFrom[account.entity])lineChart($('scenarioCashChart'),cashRows,'cash',account.name+' with scenario');else $('scenarioCashChart').replaceChildren(el('p','Complete missing category budgets to compare cash through the full horizon.','notice'));
  if(!creditMissing)lineChart($('scenarioDebtChart'),cashRows,'debt','Selected account payoff projection');else $('scenarioDebtChart').replaceChildren(el('p','Enter missing APRs to complete this debt estimate.','notice'));
  const knownLow=!after.incompleteFrom[account.entity],below=knownLow&&low<reserve;
  $('scenarioNote').textContent=combined.size+' account scenarios included. '+(below?'Cash warning: projected low falls below the selected account’s reserve of '+money(reserve)+'. ':'')+'Ending cash change versus the current plan: '+(after.incompleteFrom[account.entity]?'Incomplete':money(last.closing[cash]-old.closing[cash]))+'. Selected account interest change: '+(creditMissing||old.credit?.[values.id]?.missingFrom?'Incomplete':money(estimatedInterest-previousInterest))+'. '+after.creditWarnings.join(' · ')+(transfer?' This transfer and its fee are hypothetical. '+(base.accounts.find(a=>a.id===transfer[1])?.credit?.termsProvisional?'Receiving account terms are provisional. ':'')+'Applying copies payments only.':'')+' Balance scenarios do not change recorded account balances. Payment plans affect forecasts only; bank autopay remains separate.';
  scenarioEdits=combined;scenario={values,plans:[...combined.values()],projection:after};$('scenarioApply').disabled=false;$('scenarioApply').dataset.disabled='false';
 }
 $('scenarioForm').onsubmit=e=>{e.preventDefault();run(()=>drawScenario(scenarioInputs()));};
 $('scenarioApply').onclick=()=>run(()=>{if(!scenario)return;const plans=scenario.plans;if(plans.some(v=>balanceUnknownAt(getDraft().accounts.find(a=>a.id===v.id),v.asOf)))throw Error('Enter each account’s real principal in the opening balance editor before applying its payment plan.');updateDraft(next=>{for(const values of plans)next=installPaymentPlan(next,values.id,values);for(const id of new Set(plans.map(v=>v.from)))next.accounts.find(a=>a.id===id).reserve=Math.max(...plans.filter(v=>v.from===id).map(v=>v.reserve));return next;});message('Payment plans and cash reserve warnings applied to the budget preview. Review the bills and cash projection, then Save changes. Scenario balances and transfers were not applied.');});
 $('scenarioForm').elements.from.onchange=e=>{$('scenarioForm').elements.reserve.value=((getDraft().accounts.find(a=>a.id===e.target.value)?.reserve||0)/100).toFixed(2);};
 $('scenarioReset').onclick=()=>{scenarioEdits.clear();fillCredit();};
 function fillTransferFee(){const f=$('transferForm'),c=getDraft()?.accounts.find(a=>a.id===f.elements.to.value)?.credit;f.elements.fee.value=transferFeeAt(c,$('scenarioForm').elements.asOf.value||today())??'';}
 $('transferForm').elements.to.onchange=fillTransferFee;$('scenarioForm').elements.asOf.onchange=fillTransferFee;
 $('transferForm').onsubmit=e=>{e.preventDefault();run(()=>{const f=new FormData(e.target),amount=cents(f.get('amount')),percent=Number(f.get('fee'));if(f.get('fee')===''||!Number.isFinite(percent)||percent<0)throw Error('Enter a nonnegative transfer fee percentage.');drawScenario(scenarioInputs(),[f.get('from'),f.get('to'),amount,Math.round(amount*percent/100)]);});};
 $('baselinePreview').onclick=()=>run(()=>{const values={};for(const input of document.querySelectorAll('[data-opening-id]'))values[input.dataset.openingId]=input.value===''?null:cents(input.value);const included=[...$('openingIncluded').querySelectorAll('input:checked')].map(c=>c.value);baselineCandidate=resetBaseline(getDraft(),$('baselineDate').value,values,included);$('baselineReview').textContent='New opening date '+baselineCandidate.start+' · '+baselineCandidate.accounts.length+' accounts · '+getDraft().transactions.length+' recorded transactions replaced by these opening balances. The existing revision will remain in saved history. Remaining opening-month category targets are prorated unless you edit them. Review pending items separately before saving.';$('baselineReview').hidden=false;$('baselineApply').hidden=false;});
 $('baselineApply').onclick=()=>run(()=>{if(!baselineCandidate)return;updateDraft(()=>structuredClone(baselineCandidate));baselineCandidate=null;$('baselineApply').hidden=true;$('baselineReview').hidden=true;message('Opening balance reset is in the preview. Save changes applies it.');});
 $('openingSection').addEventListener('input',()=>{baselineCandidate=null;$('baselineApply').hidden=true;$('baselineReview').hidden=true;});
 $('oneTimeBudgetForm').onsubmit=e=>{e.preventDefault();run(()=>{const f=new FormData(e.target);updateDraft(next=>addOneTimeBudget(next,{id:crypto.randomUUID(),name:f.get('name'),month:$('budgetMonth').value,entity:$('budgetEntity').value,account:f.get('account'),amount:cents(f.get('amount'))}));e.target.elements.name.value='';e.target.elements.amount.value='';message('One-time budget added to this month’s preview. Record purchases under its category. Save changes keeps it.');});};
 function updateWeekly(){const m=getDraft();if(!m)return;const dates=weeklyDates($('budgetMonth').value,Number($('weeklyWeekday').value),m.start);$('weeklyCount').value=dates.length;$('weeklyDatesNote').textContent=dates.length+' charge dates in this tracking month: '+(dates.join(', ')||'none')+'. Adjust the count for holidays or other exceptions.';}
 $('weeklyWeekday').onchange=()=>run(updateWeekly);
 $('weeklyBudgetForm').onsubmit=e=>{e.preventDefault();run(()=>{const f=new FormData(e.target),count=Number(f.get('count')),amount=cents(f.get('amount'));if(!Number.isInteger(count)||count<0||count>6||amount<0||!Number.isSafeInteger(amount*count))throw Error('Enter a weekly amount and 0–6 charges.');updateDraft(next=>{const b=next.budgets.find(b=>b.id===f.get('budget'));if(!b)throw Error('Choose a category.');b.overrides={...b.overrides,[$('budgetMonth').value]:amount*count};b.timing={...b.timing,[$('budgetMonth').value]:{mode:'weekly',weekday:Number($('weeklyWeekday').value)}};return next;});message('This month’s category target is '+money(amount*count)+'. Other months are unchanged. Save changes keeps it.');});};
 return {render,clear,selectCredit};
}
