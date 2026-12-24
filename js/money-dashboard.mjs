import {categoryAccent} from './money-home.mjs';
import {focusCashAccount} from './money-focus.mjs';
import {addDays,balanceUnknownAt,cents, date, forecastEnd,cashTimingLabel} from './money-engine.mjs';
import {budgetMonth, seasonalMonth, monthBounds, shiftMonth, validateBudgets,budgetTimingLabel,categoryBudgetSummary} from './money-budget.mjs';
import {monthProjection, expectedRows,expectedSummary} from './money-planning.mjs';
import {changeExpectation,removeActual} from './money-actions.mjs';
import {sectionPreview,revealSection} from './money-sections.mjs';
import {incomingOwner} from './money-income.mjs';
import {savingsCategory} from './money-savings.mjs';
const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const monthName=m=>new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T00:00:00Z'));
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function cell(row,content,label){const td=el('td');if(content instanceof Node)td.append(content);else td.textContent=content;if(label)td.dataset.label=label;row.append(td);return td;}
function summaryAccounts(accounts,current){
 const rank=a=>a.type==='cash'?0:a.type!=='card'?4:a.summaryPriority!=null?1:(current[a.id]??a.opening)<0?2:3;
 return [...accounts].sort((a,b)=>rank(a)-rank(b)||(rank(a)===1?a.summaryPriority-b.summaryPriority:0));
}
function amountInput(value,label){const input=el('input');input.type='number';input.step='0.01';input.inputMode='decimal';input.value=value===null?'':(value/100).toFixed(2);input.setAttribute('aria-label',label);return input;}
function accountSelect(model,value,label,cashOnly=false,entity){const s=el('select');s.setAttribute('aria-label',label);for(const a of model.accounts.filter(a=>(!cashOnly||a.type==='cash')&&(!entity||a.entity===entity))){const o=el('option',a.name);o.value=a.id;s.append(o);}s.value=value||'';return s;}
function categoryLabel(name,id){const span=el('span',name,'category-label');span.style.setProperty('--category-accent',categoryAccent(name));return span;}
const ids=['categorySpendingSummary','accountSummary','monthMetrics','cashAlerts','balanceChart','monthChart','incomeRows','incomeTotals','billRows','billTotals','categoryRows','categoryTotals','seasonalHead','seasonalRows','seasonalTotals','planningSettings','cashTimingSettings','cashTimingDescription','transactions','unknownBills'];
function comparisonRow(name,id,expected,actual,max,missingLabel='Set target'){
 const row=el('div',undefined,'comparison-row');row.style.setProperty('--category-accent',categoryAccent(name));
 const heading=el('strong');heading.append(categoryLabel(name,id));row.append(heading);
 const chart=el('div');
 for(const [label,value,cls] of [['Expected',expected,'planned'],['Actual',actual,'actual']]){
  const line=el('div',undefined,'comparison-line'),track=el('div',undefined,'bar-track'),fill=el('span',undefined,cls);
  fill.style.width=Math.max(0,(value||0)/max*100)+'%';track.append(fill);line.append(track,el('span',label+': '+(value===null?missingLabel:money(value))));chart.append(line);
 }
 row.append(chart);return row;
}
export function setupDashboard({getModel,today,savePlan,record,action,message,setStatus,cancelRecord=()=>{},onPreview=()=>{}}){
 let saved=null,draft=null,dirty=false;
 let removing=null;
 function closeRemoval(){removing=null;const d=$('removeDialog');if(d.open&&d.close)d.close();else d.removeAttribute('open');}
 function removePrompt(target){
  removing=target;const actual=target.actual,skipped=target.skipped;
  $('removeTitle').textContent=actual?'Delete '+target.description+'?':target.description;
  $('removeError').textContent='';$('removeError').hidden=true;
  $('removeDescription').textContent=actual
   ?'Deleting removes this entry and updates account balances and recorded spending.'+(actual.scheduleKey?' Its matched expectation is skipped this time; later repeats stay.':'')+(!['adjustment','refund'].includes(actual.kind)?' Choose Put back in budget if you still expect it to happen.':'')
   :'Skip only this occurrence, or stop this recurring item from this date forward. Existing recorded history is kept.';
  $('removeBudget').hidden=!actual&&!skipped;
  $('removeBudget').textContent='Put back in budget';
  $('removeBudget').disabled=['adjustment','refund'].includes(actual?.kind);
  $('removeBudget').dataset.disabled=String(['adjustment','refund'].includes(actual?.kind));
  $('removeDelete').textContent=actual?'Delete transaction':'Skip this time';
  $('removeSeries').hidden=!!actual||target.oneTime===true;
  if(!actual&&target.oneTime){$('removeDescription').textContent='Remove this one-time expectation from the forecast. No other month is affected; you can restore it later.';$('removeDelete').textContent='Remove expected entry';}
  const d=$('removeDialog');if(d.showModal)d.showModal();else d.setAttribute('open','');
 }
 function applyRemoval(mode){action(async()=>{
  if(!removing)return;const t=removing;
  $('removeError').textContent='';$('removeError').hidden=true;
  try{
   const next=t.actual?removeActual(getDraft(),t.actual.id,mode):changeExpectation(getDraft(),t.scheduleKey,mode==='plan'?'restore':mode==='stop'?'stop':'skip');
   await savePlan(next);closeRemoval();cancelRecord();message(mode==='plan'?'Put back in budget. No actual transaction remains.':t.actual?'Transaction deleted. Balances, categories and forecasts updated.':'Removed. Saved history is retained.');
  }catch(error){if(removing===t){$('removeError').textContent=error.message;$('removeError').hidden=false;}throw error;}
 });}
 $('removeCancel').onclick=closeRemoval;
 $('removeDialog').addEventListener('cancel',()=>{removing=null;});
 $('removeBudget').onclick=()=>applyRemoval('plan');$('removeDelete').onclick=()=>applyRemoval('delete');$('removeSeries').onclick=()=>applyRemoval('stop');
 function resetDraft(){saved=getModel();draft=saved?structuredClone(saved):null;dirty=false;}
 function getDraft(){if(saved!==getModel())resetDraft();return draft;}
 function mark(){dirty=true;$('planState').textContent='Previewing changes';$('savePlan').dataset.disabled='false';$('savePlan').disabled=false;preview();}
 function run(fn){try{fn();}catch(e){message(e.message);}}
 $('budgetMonth').value=today().slice(0,7);
 for(const [id,delta] of [['prevMonth',-1],['nextMonth',1]])$(id).onclick=()=>run(()=>{const m=shiftMonth($('budgetMonth').value,delta);if(m>=$('budgetMonth').min&&m<=$('budgetMonth').max){$('budgetMonth').value=m;render();}});
 $('budgetMonth').onchange=()=>run(render);$('budgetEntity').onchange=()=>run(render);$('chartAccount').onchange=()=>run(preview);
 $('savePlan').onclick=()=>{if(!dirty)return;action(async()=>{validateBudgets(getDraft());await savePlan(structuredClone(getDraft()));});};
 $('resetPlan').onclick=()=>{resetDraft();render();message('Preview reset to the saved plan.');};
 $('repeatSeasonal').onclick=()=>run(()=>{
  const model=structuredClone(getDraft()),month=$('budgetMonth').value,year=Number(month.slice(0,4));
  for(const item of seasonalMonth(model,month,$('budgetEntity').value).items){
   const target=model.seasonalItems.find(i=>i.id===item.id);
   target.changes=[...(target.changes||[]).filter(c=>c.year<year),{year,amount:item.expected}];
   for(const key of Object.keys(target.overrides||{}))if(key>=month)delete target.overrides[key];
  }
  draft=validateBudgets(model);mark();render();message('Preview repeats these item amounts in future years. Budget moves stay in their selected months. Save changes to keep it.');
 });
 function clear(){for(const id of ['incomeSection','billsSection','spendingSection','seasonalSection'])sectionPreview(id,'');closeRemoval();$('removeTitle').textContent='';$('removeDescription').textContent='';saved=null;draft=null;dirty=false;for(const id of ids)$(id).replaceChildren();for(const id of ['monthHeading','projectionNote','seasonalHeading','seasonalBudgetNote','transactionNote','planState'])$(id).textContent='';$('chartAccount').replaceChildren();}
 function render(){
  const model=getDraft();if(!model)return;
  const min=model.start.slice(0,7),max=forecastEnd(model.start).slice(0,7),input=$('budgetMonth');input.min=min;input.max=max;
  if(!input.value||input.value<min)input.value=min;if(input.value>max)input.value=max;
  const month=input.value,entity=$('budgetEntity').value;
  $('monthHeading').textContent=monthName(month);
  $('planState').textContent=dirty?'Previewing changes':'Plan saved';$('savePlan').dataset.disabled=String(!dirty);$('savePlan').disabled=!dirty;
  const previous=$('chartAccount').value;$('chartAccount').replaceChildren();
  for(const a of model.accounts.filter(a=>a.entity===entity&&a.type==='cash')){const o=el('option',a.name);o.value=a.id;$('chartAccount').append(o);}
  if([...$('chartAccount').options].some(o=>o.value===previous))$('chartAccount').value=previous;
  renderExpected(model,month,entity,'income','incomeRows','incomeTotals');
  renderExpected(model,month,entity,'bills','billRows','billTotals');
  renderCategories(model,month,entity);renderSeasonal(model,month,entity);renderTransactions(model,month,entity);renderSettings(model,entity);
  const select=$('transactionCategory'),chosen=select.value;select.replaceChildren();
  const choices=new Map((model.budgets||[]).filter(b=>!b.oneTimeMonth||b.oneTimeMonth===month).map(b=>[b.name,b.shortName||b.name]));
  for(const s of model.schedules)if(s.category&&!choices.has(s.category))choices.set(s.category,s.category);
  for(const b of model.savingsBuckets||[])choices.set(savingsCategory(b),savingsCategory(b));
  choices.set('Other','Other');for(const t of model.transactions)if(t.category&&!choices.has(t.category))choices.set(t.category,t.category);
  for(const [name,label] of choices){const o=el('option',label);o.value=name;select.append(o);}if(choices.has(chosen))select.value=chosen;
  $('unknownBills').replaceChildren();for(const b of (model.unscheduledBills||[]).filter(b=>b.entity===entity)){const p=el('p',b.name+' — '+b.reason+' ','notice'),link=el('a','Review / edit');link.href='#billReviewEntry';p.append(link);$('unknownBills').append(p);}
  preview();
 }
 function preview(){
  const model=getDraft();if(!model)return;
  const month=$('budgetMonth').value,entity=$('budgetEntity').value,p=monthProjection(model,month,today());
  const incomplete=p.incompleteFrom[entity],relevant=model.accounts.filter(a=>a.entity===entity);$('accountSummary').replaceChildren();
  for(const a of summaryAccounts(relevant,p.current)){
   const row=el('tr');row.dataset.accountId=a.id;row.toggleAttribute('data-debt-private',a.type!=='cash');cell(row,a.name,'Account');
   const amount=(value,label,unknown)=>{const td=cell(row,unknown||money(value??0),label);if(!unknown&&(value??0)<0)td.classList.add('negative');return td;};
   amount(p.opening[a.id],'Month opening',balanceUnknownAt(a,addDays(month+'-01',-1))?'Unknown':incomplete&&incomplete<month?'Incomplete plan':null);
   amount(p.current[a.id],'Current',balanceUnknownAt(a,today())?'Unknown':null);
   const td=amount(p.closing[a.id],'Projected month-end',balanceUnknownAt(a,today())?'Unknown':incomplete?'Incomplete plan':null);
   if(!balanceUnknownAt(a,today())&&!incomplete){
    if(a.type==='cash'&&p.closing[a.id]<a.reserve)td.classList.add('low');
    if(p.days.at(-1)?.credit?.[a.id]?.missingFrom)td.append(el('small','Interest incomplete · APR needed','summary-note'));
    if(a.type==='card'){
     const payments=p.days.filter(d=>d.date.startsWith(month)).flatMap(d=>d.events).filter(t=>t.kind==='transfer'&&['plan','forecast'].includes(t.status)).reduce((sum,t)=>sum+t.entries.filter(e=>e.account===a.id&&e.amount>0).reduce((n,e)=>n+e.amount,0),0);
     if(payments)td.append(el('small','Payments in forecast '+money(payments),'summary-note'));
     else if((p.current[a.id]??0)<0&&month>=today().slice(0,7))td.append(el('small','No remaining planned payment this month','summary-note'));
    }
   }
   $('accountSummary').append(row);
  }
  const account=$('chartAccount').value,days=p.days.filter(d=>d.date.startsWith(month));
  $('cashAlerts').replaceChildren();for(const a of relevant.filter(a=>a.type==='cash'&&(entity!=='household'||!model.planning?.debtFocus||a.id===focusCashAccount(model,entity)?.id))){const danger=days.filter(d=>d.date>=today()).find(d=>d.low[a.id]<a.reserve);if(danger)$('cashAlerts').append(el('p',a.name+': possible low '+money(danger.low[a.id])+' on '+danger.date+' is below your '+money(a.reserve)+' reserve. Same-day timing: '+cashTimingLabel(model).toLowerCase()+'.','notice'));}
  let incoming=0,outgoing=0;for(const d of days)for(const t of d.events)for(const e of t.entries)if(e.account===account){if(e.amount>0)incoming+=e.amount;else outgoing-=e.amount;}
  $('monthMetrics').replaceChildren();for(const [label,value] of [['Expected in',incoming],['Expected out',outgoing],['Projected month-end',p.closing[account]??0]]){const card=el('div',undefined,'metric');card.append(el('span',label),el('strong',incomplete&&label!=='Expected in'?'Incomplete plan':money(value),!incomplete&&value<0?'low':''));$('monthMetrics').append(card);}
  $('projectionNote').textContent=(month===model.start.slice(0,7)&&model.start.slice(-2)!=='01'?'Opening month starts '+model.start+'; variable targets are prorated. ':'')+(p.warnings.length?'Plan incomplete: '+p.warnings.join('; ')+'. ':'')+'Projected balances include the saved plan plus changes currently shown. Negative credit-card balances mean money owed.';
  if(p.creditWarnings.length){const note=el('span',' '+p.creditWarnings.join(' · ')+'.');note.setAttribute('data-debt-private','');$('projectionNote').append(note);}
  if(model.baseline?.notes?.length){const note=el('span',' Opening snapshot: '+model.baseline.notes.join(' · ')+'.');note.setAttribute('data-debt-private','');$('projectionNote').append(note);}
  if(incomplete){$('projectionNote').append(document.createTextNode(' Set category targets and funding from '+incomplete+' onward to complete this projection.'));$('balanceChart').replaceChildren(el('p','Complete the missing category budgets before using this balance projection.','notice'));}
  else balanceGraph(days,account);
  const b=budgetMonth(model,month,entity,today());sectionPreview('spendingSection',(b.missing?'Targets incomplete':'Budget '+money(b.totals.budget))+' · Spent '+money(b.totals.spent)+' · Remaining '+(b.missing?'Incomplete':money(b.totals.remaining)));$('monthChart').replaceChildren();renderSpendingSummary(b,month);
  const max=Math.max(1,...b.buckets.flatMap(x=>[x.allowance||0,x.spent]));
  for(const item of b.buckets)$('monthChart').append(comparisonRow(item.shortName||item.name,item.id,item.allowance,item.spent,max));
  const total=comparisonRow('Overall — categories shown','overall',b.missing?null:b.totals.budget,b.totals.spent,Math.max(1,b.totals.budget,b.totals.spent),'Incomplete targets');
  total.id='categoryOverall';total.classList.add('comparison-total');
  const remaining=b.totals.remaining,status=el('p',!b.buckets.length?'Add category targets to compare overall spending.':b.missing?'Set all category targets to see your overall under / over amount.':remaining===0?'On budget overall so far':money(Math.abs(remaining))+(remaining>0?' under':' over')+' overall so far','comparison-status');
  status.classList.toggle('low',!b.missing&&remaining<0);total.append(status,el('p','This month’s category targets versus purchases recorded so far, including pending. Bills and transfers are separate.','help'));
  const outside=b.outside.filter(t=>!t.scheduleKey).reduce((n,t)=>n+(t.unbudgetedAmount??-t.entries[0].amount),0);
  if(outside){const note=el('p','Other recorded expenses outside these categories: '+money(outside)+'. ','help'),link=el('a','Review other spending');link.href='#spendingSection';note.append(link);total.append(note);}
  $('monthChart').append(total);
  const footer=$('categoryBudgetTotal');if(footer){footer.cells[1].textContent=b.missing?'Incomplete':money(b.totals.budget);footer.cells[2].textContent=money(b.totals.spent);footer.cells[3].textContent=b.missing?'Incomplete':money(b.totals.remaining);footer.cells[3].classList.toggle('low',!b.missing&&b.totals.remaining<0);}
  for(const item of b.buckets){const row=[...document.querySelectorAll('[data-budget-id]')].find(r=>r.dataset.budgetId===item.id);if(row){
   const allowance=row.querySelector('[data-value="allowance"]');if(allowance)allowance.textContent=item.allowance===null?'Set target':money(item.allowance);
   const source=row.querySelector('[data-value="source"]');if(source){
    const moved=item.yoyMoves?.[month]||0;
    source.textContent=(item.partial?'Full month '+money(item.full||0)+' · opening-month allowance shown':'From the YOY list below')+
      (moved?' · '+money(Math.abs(moved))+(moved<0?' moved out':' moved in'):'');
   }
   row.querySelector('[data-value="spent"]').textContent=money(item.spent);const remainder=row.querySelector('[data-value="remaining"]');remainder.textContent=item.remaining===null?'Set target':money(item.remaining);remainder.classList.toggle('low',item.remaining!==null&&item.remaining<0);
  }}
  onPreview(model);
 }
 function balanceGraph(days,account){
  $('balanceChart').replaceChildren();if(!days.length||!account)return;
  const values=[days[0].opening[account],...days.map(d=>d.closing[account])],lo=Math.min(...values),hi=Math.max(...values),range=Math.max(1,hi-lo);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 560 180');svg.setAttribute('role','img');svg.setAttribute('aria-label','Projected balance from '+money(values[0])+' to '+money(values.at(-1)));
  const path=document.createElementNS(svg.namespaceURI,'polyline');path.setAttribute('points',values.map((v,i)=>(10+i/(values.length-1)*540)+','+(160-(v-lo)/range*140)).join(' '));path.setAttribute('class','balance-line');svg.append(path);
  $('balanceChart').append(svg,el('p','Opening '+money(values[0])+' → Month-end '+money(values.at(-1)),'help'));
 }
 function renderExpected(model,month,entity,kind,id,totalId){
  $(id).replaceChildren();const rows=expectedRows(model,month,entity,kind),asOf=today(),summary=expectedSummary(rows,month,asOf);
  for(const t of rows){
   const row=el('tr'),entry=t.entries[0],label=t.description;row.toggleAttribute('data-debt-private',t.entries.some(e=>model.accounts.find(a=>a.id===e.account)?.type!=='cash'));
   const name=el('div');name.append(el('strong',label));if(t.estimated)name.append(el('small','Estimate · adjust as needed'));if(t.funding==='distribution')name.append(el('small','Owner payout · business to household'));cell(row,name,kind==='income'?'Income':'Bill');
   const when=el('input');when.type='date';when.value=t.date;when.setAttribute('aria-label','Date for '+label);cell(row,when,'Date');
   const account=accountSelect(model,entry.account,'Account for '+label,t.funding==='distribution',t.funding==='distribution'?'business':undefined),accountBox=el('div');accountBox.append(account);let destination=null;if(t.kind==='transfer'){destination=accountSelect(model,t.entries[1].account,'Destination for '+label,t.funding==='distribution',t.funding==='distribution'?'household':undefined);accountBox.append(el('small','To'),destination);}cell(row,accountBox,'Account');
   const amount=amountInput(Math.abs(entry.amount),'Expected '+label);amount.min='0';cell(row,amount,'Expected');
   const text=t.actual?money(Math.abs(t.actual.entries[0].amount))+' · '+t.actual.status+' · '+t.actual.date:t.skipped?'Skipped this time':'—',actualCell=cell(row,text,'Actual');
   if(t.actual?.date>asOf)actualCell.append(el('small','Future-dated: excluded from today’s balance. Edit actual date if already received or paid.'));
   const button=el('button',t.actual?'Edit actual':t.skipped?'Put back in budget':'Record');const actions=el('div',undefined,'row-actions');actions.append(button);const remove=el('button','Remove');remove.onclick=()=>removePrompt(t);actions.append(remove);cell(row,actions,'');
   if(t.actual){when.disabled=true;account.disabled=true;amount.disabled=true;if(destination)destination.disabled=true;}
   if(t.skipped){when.disabled=true;account.disabled=true;amount.disabled=true;if(destination)destination.disabled=true;}
   button.onclick=()=>t.skipped?action(()=>savePlan(changeExpectation(getDraft(),t.scheduleKey,'restore'))):record(t.actual||t);button.disabled=!t.actual&&!t.skipped&&entry.amount===0;button.dataset.disabled=String(button.disabled);
   const change=()=>run(()=>{
    const n=cents(amount.value);if(n<0)throw Error('Use a positive expected amount.');date(when.value);if(when.value<model.start)throw Error('Date is before your opening balance.');
    if(destination&&destination.value===account.value)throw Error('Choose different transfer accounts.');
    if(t.creditPayment&&destination.value!==t.entries[1].account)throw Error('Use the debt planner to change this payment’s destination.');
    const source=model.schedules.find(s=>s.id===t.scheduleKey.slice(0,-11));
    source.overrides={...source.overrides,[t.nominalDate]:{amount:kind==='income'?n:-n,date:when.value,account:account.value,...(destination?{to:destination.value}:{})}};
    mark();renderExpected(model,month,entity,kind,id,totalId);
   });
   for(const input of [when,account,amount,destination].filter(Boolean))input.onchange=change;
   $(id).append(row);
  }
  sectionPreview(kind==='income'?'incomeSection':'billsSection',(kind==='income'?'Deposits ':'Planned ')+money(summary.total)+' · Recorded '+money(summary.recorded)+(summary.pending?' (includes '+money(summary.pending)+' pending)':'')+(summary.futureDated?' · Future-dated '+money(summary.futureDated)+' (excluded today)':'')+' · Still expected '+money(summary.remaining)+' · '+summary.toRecord+' to record');
  if(!$(id).children.length){const row=el('tr');cell(row,'No expected entries for this month.').colSpan=6;$(id).append(row);}
  $(totalId).replaceChildren();const total=el('tr');cell(total,'Total · original estimates / recorded through '+asOf).colSpan=3;cell(total,money(summary.planned));cell(total,money(summary.recorded));cell(total,'');$(totalId).append(total);
 }
 function renderSpendingSummary(result,month){
  const target=$('categorySpendingSummary'),summary=categoryBudgetSummary(result.buckets,result.outside),total=summary.all;target.replaceChildren();
  target.append(el('h3','Spending budget · '+month));
  if(!total.count){target.append(el('p','Add category targets to see your combined spending allowance.'));return;}
  const metrics=el('div',undefined,'metrics');
  for(const [label,value]of [['Month’s category budget',total.missing?'Incomplete':money(total.budget)],['Spent so far · net of refunds',money(total.spent)],['Left across all categories',total.missing?'Incomplete':money(total.remaining)]]){const card=el('div',undefined,'metric');card.append(el('span',label),el('strong',value));if(label==='Left across all categories'&&!total.missing&&total.remaining<0)card.classList.add('low');metrics.append(card);}target.append(metrics);
  target.append(el('p',total.missing?'Set missing targets before relying on a combined remainder.':total.remaining>=0?'Category overages are offset by underspending elsewhere. The combined budget still has '+money(total.remaining)+' left for this month.':'Combined category spending is '+money(-total.remaining)+' over this month’s budget.','category-total-status'));
  const text=group=>group.missing?'Incomplete':money(group.remaining);target.append(el('p','Everyday categories left: '+text(summary.everyday)+' · YOY / one-time earmarks left: '+text(summary.earmarked)+' (included above).','help'));
  const help=el('details'),title=el('summary','What this total covers');help.append(title,el('p','This allowance covers the rest of the month. Earmarks may still be needed for their planned expenses. Cash outlook also accounts for bills outside these categories, transfers, savings and your cash floor.','help'));target.append(help);
  if(summary.outside)target.append(el('p','Other recorded spending outside category budgets: '+money(summary.outside)+'. Review Activity to categorize it; it is excluded from these category totals.','notice'));
  const edit=el('button','Edit category budgets');edit.type='button';edit.onclick=()=>{revealSection($('spendingSection'));$('spendingSection').scrollIntoView({behavior:'smooth'});};target.append(edit);
 }
 function renderCategories(model,month,entity){
  $('categoryRows').replaceChildren();const result=budgetMonth(model,month,entity,today());
  for(const b of result.buckets){
   const row=el('tr');row.dataset.budgetId=b.id;
   const label=el('div');label.append(categoryLabel(b.seasonal?'YOY extras total':b.shortName||b.name,b.id));
   if(b.oneTimeMonth)label.append(el('small','One time · '+b.oneTimeMonth));
   let input;
   if(b.seasonal){const link=el('a','Edit YOY list ↓');link.href='#seasonalSection';const note=el('small');note.append(link);label.append(note);}
   cell(row,label,'Category');
   if(b.seasonal){const total=el('div'),value=el('strong'),source=el('small');value.dataset.value='allowance';source.dataset.value='source';total.append(value,source);cell(row,total,'Budget');}
   else{input=amountInput(b.allowance,'Budget for '+b.name);input.min='0';cell(row,input,'Budget');}
   cell(row,money(b.spent),'Actual').dataset.value='spent';cell(row,b.remaining===null?'Set target':money(b.remaining),'Remaining').dataset.value='remaining';
   const account=accountSelect(model,b.funding?.[month]||b.account,'Fund '+b.name+' from',true,entity);cell(row,account,'Fund from');
   if(input)input.onchange=()=>run(()=>{const n=cents(input.value);if(n<0)throw Error('Budget cannot be negative.');const item=model.budgets.find(i=>i.id===b.id);item.overrides={...item.overrides,[month]:n};mark();});
   const timing=el('button','Edit timing: '+budgetTimingLabel(model,b,month));timing.type='button';timing.onclick=()=>document.dispatchEvent(new window.CustomEvent('money-edit-budget-timing',{detail:{budget:b.id}}));label.append(timing);
   if(b.seasonal){const move=el('button','Move YOY budget');move.type='button';move.onclick=()=>document.dispatchEvent(new window.CustomEvent('money-open-budget-move',{detail:{from:b.id,month}}));label.append(move);}
   account.onchange=()=>{const item=model.budgets.find(i=>i.id===b.id);item.funding={...item.funding,[month]:account.value};mark();};$('categoryRows').append(row);
  }
  $('categoryTotals').replaceChildren();const tr=el('tr');tr.id='categoryBudgetTotal';cell(tr,'All category budgets');cell(tr,result.missing?'Incomplete':money(result.totals.budget));cell(tr,money(result.totals.spent));const left=cell(tr,result.missing?'Incomplete':money(result.totals.remaining));left.classList.toggle('low',!result.missing&&result.totals.remaining<0);cell(tr,'Includes YOY once');$('categoryTotals').append(tr);
 }
 function renderSeasonal(model,month,entity){
  const result=seasonalMonth(model,month,entity),year=Number(month.slice(0,4));
  $('seasonalHeading').textContent='Your YOY-'+new Intl.DateTimeFormat('en-US',{month:'short',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z')).toUpperCase()+' list. Edit this month, or repeat the amounts into future years.';
  $('seasonalHead').replaceChildren();const header=el('tr');for(const label of ['Expense',String(year),String(year+1),String(year+2)])header.append(el('th',label));$('seasonalHead').append(header);
  $('seasonalRows').replaceChildren();for(const item of result.items){const row=el('tr');const label=el('div');label.append(el('strong',item.name));if(item.review){label.append(el('small',item.review));const review=el('button','Review note');review.type='button';review.onclick=()=>{const note=el('input');note.value=item.review;note.setAttribute('aria-label','Review note for '+item.name);const done=el('button','Save note / clear if resolved');done.type='button';done.onclick=()=>run(()=>{const source=model.seasonalItems.find(i=>i.id===item.id);if(note.value.trim())source.review=note.value.trim();else delete source.review;mark();renderSeasonal(model,month,entity);});label.append(note,done);review.remove();};label.append(review);}cell(row,label,'Expense');const input=amountInput(item.expected,'Expected '+item.name);cell(row,input,String(year));
   for(let offset=1;offset<=2;offset++){const future=seasonalMonth(model,(year+offset)+month.slice(4),entity).items.find(i=>i.id===item.id);cell(row,money(future.expected),String(year+offset));}
   input.onchange=()=>run(()=>{
    const value=cents(input.value),next=structuredClone(getDraft());
    input.value=(item.expected/100).toFixed(2);
    const source=next.seasonalItems.find(i=>i.id===item.id);source.overrides={...source.overrides,[month]:value};
    const budget=next.budgets.find(b=>b.seasonal&&b.entity===entity);if(budget?.overrides)delete budget.overrides[month];
    draft=validateBudgets(next);mark();renderSeasonal(next,month,entity);
   });$('seasonalRows').append(row);
  }
  $('seasonalTotals').replaceChildren();const total=el('tr');cell(total,'Itemized plan total');for(let offset=0;offset<=2;offset++)cell(total,money(seasonalMonth(model,(year+offset)+month.slice(4),entity).total));$('seasonalTotals').append(total);
  const budget=budgetMonth(model,month,entity,today()).buckets.find(b=>b.seasonal);
  sectionPreview('seasonalSection','Itemized '+money(result.total)+' · Budget '+(budget?.allowance==null?'Set target':money(budget.allowance)));
  const gap=budget?.allowance!=null&&budget.yoyMoves?.[month]<0?Math.max(0,result.total-budget.allowance):0;
  $('seasonalBudgetNote').textContent=budget?'This list feeds the YOY row above. The row shows the adjusted budget, including any moves. '+
   (gap?'If all listed items go ahead, '+money(gap)+' would still need to be covered.':''):'No seasonal budget is configured for this view.';
 }
 function renderTransactions(model,month,entity){
  $('transactions').replaceChildren();const entries=[...model.transactions].filter(t=>!t.scheduleKey&&incomingOwner(model,t)!==entity&&t.date.startsWith(month)&&(t.expenseEntity||model.accounts.find(a=>a.id===t.entries[0].account)?.entity)===entity).sort((a,b)=>b.date.localeCompare(a.date));const count=entries.length;
  for(const t of entries.slice(0,300)){
   const row=el('tr');row.toggleAttribute('data-debt-private',!['expense','refund'].includes(t.kind)&&t.entries.some(e=>model.accounts.find(a=>a.id===e.account)?.type!=='cash'));cell(row,t.date);cell(row,t.description);const category=(model.budgets||[]).find(b=>[b.name,...(b.aliases||[])].some(n=>n.trim().toLowerCase()===(t.category||'').trim().toLowerCase()));cell(row,categoryLabel(category?.shortName||t.category||t.kind,category?.id));cell(row,t.entries.map(e=>model.accounts.find(a=>a.id===e.account).name+': '+money(e.amount)).join(' → '));
   const status=el('select');status.setAttribute('aria-label','Status for '+t.description);for(const name of ['pending','cleared','reconciled']){const o=el('option',name);o.value=name;status.append(o);}status.value=t.status;status.onchange=()=>action(()=>setStatus(t.id,status.value));cell(row,status);const controls=el('div',undefined,'row-actions');const edit=el('button','Edit');edit.onclick=()=>record(t);const remove=el('button','Remove');remove.onclick=()=>removePrompt({description:t.description,actual:t});controls.append(edit,remove);cell(row,controls);$('transactions').append(row);
  }
  $('transactionNote').textContent=count+' other transactions this month.'+(count>300?' First 300 shown; use Activity to search all entries.':'')+' Recorded income and bill matches appear in their sections above.';
 }
 function renderSettings(model,entity){
  const timing=$('cashTimingSettings');timing.replaceChildren();
  const timingLabel=el('label'),incomeFirst=el('input');timingLabel.className='check-label';incomeFirst.type='checkbox';incomeFirst.checked=model.planning?.incomeFirst===true;
  timingLabel.append(incomeFirst,document.createTextNode('Count income before bills on the same day'));timing.append(timingLabel);
  incomeFirst.onchange=()=>{model.planning={...model.planning,incomeFirst:incomeFirst.checked};mark();renderSettings(model,entity);};
  $('cashTimingDescription').textContent='Daily lows use '+cashTimingLabel(model).toLowerCase()+'. Opening cash is included; current balances and daily closing totals are unchanged by this timing setting.';
  $('planningSettings').replaceChildren();
  for(const p of (model.planning?.cardPayoffs||[]).filter(p=>model.accounts.find(a=>a.id===p.card)?.entity===entity&&(!model.accounts.find(a=>a.id===p.card)?.credit?.scheduleId||model.schedules.find(s=>s.id===model.accounts.find(a=>a.id===p.card)?.credit?.scheduleId)?.enabled===false))){
   const label=el('label');label.className='check-label';const input=el('input');input.type='checkbox';input.checked=p.enabled!==false;label.append(input,document.createTextNode('Forecast only: assume full '+model.accounts.find(a=>a.id===p.card).name+' payoff by month-end (current cash and category spending unchanged)'));input.onchange=()=>{p.enabled=input.checked;mark();};$('planningSettings').append(label);
  }
 }
 return {acceptSaved:resetDraft,removeExpected:removePrompt,remove:t=>removePrompt({description:t.description,actual:t}),render,clear,rebaseSnapshots:(previous,next)=>{if(saved===previous){saved=next;draft.forecastSnapshots=structuredClone(next.forecastSnapshots);}},draft:getDraft,hasChanges:()=>dirty,update:fn=>{const next=fn(structuredClone(getDraft()));validateBudgets(next);draft=next;dirty=true;render();}};
}
