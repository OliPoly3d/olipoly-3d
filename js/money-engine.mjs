// Pure cash-flow functions. Amounts are signed integer cents; card debt is negative.
import {spendingParts,validateAllocations,validateRefunds,scaleAllocations} from './money-categories.mjs';
import {validRecurrence,calendarFrequency,nominalDates,dayStride} from './money-recurrence.mjs';
export const statuses = ['pending', 'cleared', 'reconciled'];
export const principalSnapshots=account=>account.principalSnapshots||[];
export const balanceUnknownAt=(account,asOf)=>!!account.balanceUnknown&&!principalSnapshots(account).some(s=>s.date<=asOf);
export const forecastMonths = 60;
export const cashTimingLabel = model => model.planning?.incomeFirst === true ? 'Income before bills' : 'Debits before deposits';
export function forecastEnd(start) {
  const d = date(start);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + forecastMonths, 0)));
}
export function date(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('Use a complete calendar date.');
  const d = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== value) throw Error('Invalid date.');
  return d;
}
export const iso = d => d.toISOString().slice(0, 10);
export function addDays(value, days) { const d = date(value); d.setUTCDate(d.getUTCDate() + days); return iso(d); }
export function cents(value) {
  if (!/^-?\d+(\.\d{1,2})?$/.test(String(value))) throw Error('Enter dollars with at most two decimal places.');
  const n = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(n)) throw Error('Amount is too large.');
  return n;
}
function integer(n) { if (!Number.isSafeInteger(n)) throw Error('Amounts must be integer cents.'); }
function unique(items) {
  if (new Set(items.map(x => x.id)).size !== items.length || items.some(x => typeof x.id !== 'string' || !x.id)) throw Error('Missing or duplicate ID.');
}
function validateDistribution(model,from,to){
 if(!model.accounts.some(a=>a.id===from&&a.entity==='business'&&a.type==='cash')||!model.accounts.some(a=>a.id===to&&a.entity==='household'&&a.type==='cash'))throw Error('Owner distributions need business cash and a household cash destination.');
}
export function validate(model) {
  if (model.version !== 1) throw Error('Unsupported Money file version.');
  date(model.start);
  if(model.planning?.incomeFirst!==undefined&&typeof model.planning.incomeFirst!=='boolean')throw Error('Choose a valid same-day cash timing setting.');
  for (const k of ['accounts', 'transactions', 'schedules']) {
    if (!Array.isArray(model[k])) throw Error('Missing ' + k);
    unique(model[k]);
  }
  const ids = new Set(model.accounts.map(x => x.id));
  for (const a of model.accounts) {
    if (!a.name || !['household', 'business', 'custodial'].includes(a.entity) || !['cash', 'card', 'loan'].includes(a.type)) throw Error('Invalid account.');
    integer(a.opening); integer(a.reserve);
    if(a.principalSnapshots!==undefined&&!Array.isArray(a.principalSnapshots))throw Error('Invalid dated principals.');
    let priorSnapshot='';const snapshotDates=new Set();for(const s of principalSnapshots(a)){date(s.date);integer(s.balance);if(a.type!=='loan'||s.date<model.start||s.balance>0||snapshotDates.has(s.date)||s.date<priorSnapshot)throw Error('A dated loan principal must have a unique date on or after tracking begins and cannot be positive.');snapshotDates.add(s.date);priorSnapshot=s.date;}
    if(a.balanceUnknown!==undefined&&typeof a.balanceUnknown!=='boolean')throw Error('Invalid unknown-balance flag.');
    if(a.summaryPriority!==undefined&&(!Number.isSafeInteger(a.summaryPriority)||a.summaryPriority<0))throw Error('Invalid account summary priority.');
  }
  const keys = new Set();
  for (const t of model.transactions) {
    date(t.date);
    if (t.date < model.start) throw Error('Transaction predates opening balances.');
    if (!statuses.includes(t.status)) throw Error('Invalid transaction status.');
    if (t.scheduleKey) {
      if (keys.has(t.scheduleKey)) throw Error('Scheduled payment already recorded.');
      keys.add(t.scheduleKey);
    }
    if (!t.description || !Array.isArray(t.entries) || !t.entries.length) throw Error('Missing transaction details.');
    for (const e of t.entries) { if (!ids.has(e.account)) throw Error('Unknown account.'); integer(e.amount); }
    if (t.kind === 'transfer' && (t.entries.length !== 2 || t.entries[0].account === t.entries[1].account || t.entries.reduce((n,e)=>n+e.amount,0) !== 0)) throw Error('Transfer must balance across two accounts.');
    if (!['expense','refund','income','transfer','adjustment'].includes(t.kind)) throw Error('Invalid transaction kind.');
    if (t.kind !== 'transfer' && t.entries.length !== 1) throw Error('Use one account for this transaction.');
    if (t.kind === 'expense' && (!t.category || t.entries[0].amount >= 0)) throw Error('Expense needs a category and negative amount.');
    if (t.kind === 'income' && t.entries[0].amount <= 0) throw Error('Income must be positive.');
    if(t.kind==='refund'&&(!t.category||t.entries[0].amount<=0))throw Error('A refund needs a category and positive received amount.');
    validateAllocations(t);
    if(t.funding==='distribution'){if(t.kind!=='transfer'||t.entries[0].amount>=0)throw Error('Owner distributions must be outgoing transfers.');validateDistribution(model,t.entries[0].account,t.entries[1]?.account);}
  }
  for (const s of model.schedules) {
    date(s.anchor); if (s.end) date(s.end);
    if (!s.name || !ids.has(s.account) || !validRecurrence(s)) throw Error('Invalid schedule.');
    if (s.to && (!ids.has(s.to) || s.to === s.account)) throw Error('Invalid transfer destination.');
    integer(s.amount); integer(s.firstPayBonus || 0);
    if(s.allocations)validateAllocations({kind:s.to||s.amount>=0?'transfer':'expense',entries:[{amount:s.amount}],allocations:s.allocations});
    if (s.to && s.amount >= 0) throw Error('Transfer schedule amount must be negative.');
    if(s.funding==='distribution')validateDistribution(model,s.account,s.to);
    if (calendarFrequency(s) && (!Number.isInteger(s.day) || s.day < 1 || s.day > 31)) throw Error('Invalid calendar day.');
    for (const p of s.changes || []) { date(p.date); integer(p.amount); }
    for (const skipped of s.skipped || []) date(skipped);
    if(s.stoppedFrom)date(s.stoppedFrom);
    for (const [key, o] of Object.entries(s.overrides || {})) {
      date(key); if (o.date) date(o.date); if (o.amount!==undefined || !o.date) integer(o.amount);
      if (o.account && !ids.has(o.account)) throw Error('Unknown expected account.');
      if (o.to && (!s.to || !ids.has(o.to))) throw Error('Unknown expected transfer destination.');
      if (s.to && (o.amount > 0 || (o.account||s.account)===(o.to||s.to))) throw Error('Expected transfer must be outgoing to a different account.');
      if (!s.to && s.amount > 0 && o.amount < 0) throw Error('Expected income cannot be negative.');
      if (!s.to && s.amount < 0 && o.amount > 0) throw Error('Expected expense cannot be positive.');
      if (o.date && o.date < model.start) throw Error('Expected date predates opening balances.');
      if(s.funding==='distribution')validateDistribution(model,o.account||s.account,o.to||s.to);
    }
  }
  return validateRefunds(model);
}
export function occurrences(model, end, {includeSkipped=false}={}) {
  const matched = new Set(model.transactions.map(t => t.scheduleKey).filter(Boolean));
  const result = [];
  for (const s of model.schedules) {
    if (s.enabled === false) continue;
    const limit = s.end && s.end < end ? s.end : end;
    const moved=Object.entries(s.overrides||{}).filter(([key,o])=>(!s.end||key<=s.end)&&o.date&&o.date<=end).map(([key])=>key),nominalEnd=[limit,...moved].sort().at(-1);
    for (const day of nominalDates(s,nominalEnd)) {
      // Overrides may move an occurrence across a month boundary, in either direction.
      const nominalDay = day;
      const override = s.overrides?.[nominalDay], eventDate = override?.date || day;
      const key = `${s.id}:${day}`;
      const skipped=(s.skipped||[]).includes(day);
      if (day >= s.anchor && eventDate >= model.start && (!s.end||day<=s.end) && (!s.stoppedFrom||day<s.stoppedFrom) && !matched.has(key) && (!skipped||includeSkipped)) {
        let amount = [...(s.changes || [])].sort((a,b)=>a.date.localeCompare(b.date)).filter(x=>x.date<=day).at(-1)?.amount ?? s.amount;
        if (!calendarFrequency(s) && addDays(day,-dayStride(s)).slice(0,7) !== day.slice(0,7)) amount += s.firstPayBonus || 0;
        if (override?.amount!==undefined) amount = override.amount;
        const entries = [{account:override?.account || s.account,amount}];
        if (s.to) entries.push({account:override?.to || s.to,amount:-amount});
        if (eventDate <= end && (!s.end || nominalDay <= s.end)) result.push({id:key,scheduleKey:key,nominalDate:nominalDay,date:eventDate,description:s.name,kind:s.to?'transfer':(amount<0 || amount===0&&s.amount<0)?'expense':'income',category:s.category||'Scheduled',status:'forecast',entries,estimated:s.estimated===true,skipped,expenseEntity:s.expenseEntity,funding:s.funding,incomeType:s.incomeType,oneTime:s.oneTime===true,...(s.savingsBucket?{savingsBucket:s.savingsBucket}:{}),...(s.allocations?{allocations:scaleAllocations(s.allocations,Math.abs(amount))}:{})});
      }
    }
  }
  return result;
}
export function balances(model, asOf, postedOnly=false) {
  const out = Object.fromEntries(model.accounts.map(a=>[a.id,a.opening]));
  const snapshots=new Map(model.accounts.map(a=>[a.id,principalSnapshots(a).filter(s=>s.date<=asOf).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)]).filter(([,s])=>s));
  for(const [id,snapshot] of snapshots)out[id]=snapshot.balance;
  for (const t of model.transactions) if (t.date<=asOf && (!postedOnly || t.status!=='pending')) for (const e of t.entries) if(!snapshots.has(e.account)||t.date>snapshots.get(e.account).date)out[e.account]+=e.amount;
  return out;
}
export function forecast(model, end, plannedEvents = []) {
  validate(model); date(end);
  if (end < model.start || end > forecastEnd(model.start)) throw Error('Choose an end date within '+forecastMonths+' months.');
  for (const t of plannedEvents) {date(t.date); for (const e of t.entries) {integer(e.amount);if (!model.accounts.some(a=>a.id===e.account)) throw Error('Unknown planned account.');}}
  const events = [...model.transactions, ...occurrences(model,end), ...plannedEvents].filter(t=>t.date<=end && t.date>=model.start).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  for(const a of model.accounts)for(const snapshot of principalSnapshots(a).filter(s=>s.date<=end).sort((a,b)=>a.date.localeCompare(b.date))){
    const prior=a.opening+events.filter(t=>t.date<=snapshot.date).reduce((sum,t)=>sum+t.entries.filter(e=>e.account===a.id).reduce((n,e)=>n+e.amount,0),0);
    events.push({id:'principal-snapshot:'+a.id+':'+snapshot.date,date:snapshot.date,description:a.name+' — confirmed principal',kind:'adjustment',status:'plan',principalSnapshot:true,entries:[{account:a.id,amount:snapshot.balance-prior}]});
  }
  const grouped = new Map();
  for (const e of events) { if(!grouped.has(e.date)) grouped.set(e.date,[]); grouped.get(e.date).push(e); }
  const running = Object.fromEntries(model.accounts.map(a=>[a.id,a.opening]));
  const days=[];
  for(let day=model.start;day<=end;day=addDays(day,1)) {
    const opening={...running}; const low={...running}; const today=grouped.get(day)||[];
    // Income-first is a saved planning assumption; other incoming transfers stay conservative.
    const income=Object.fromEntries(model.accounts.map(a=>[a.id,0]));
    for (const t of today) for(const e of t.entries) {
      if(e.amount<0) low[e.account]+=e.amount;
      else if(model.planning?.incomeFirst===true&&t.kind==='income')income[e.account]+=e.amount;
    }
    for(const a of model.accounts)low[a.id]=Math.min(opening[a.id],low[a.id]+income[a.id]);
    for (const t of today) for(const e of t.entries) running[e.account]+=e.amount;
    days.push({date:day,opening,closing:{...running},low,events:today});
  }
  return days;
}
export function monthly(days, account) {
  const groups=new Map();
  for(const d of days) {
    const key=d.date.slice(0,7);
    const g=groups.get(key)||{month:key,opening:d.opening[account],closing:0,low:Infinity};
    g.closing=d.closing[account];g.low=Math.min(g.low,d.low[account]);groups.set(key,g);
  }
  return [...groups.values()];
}
export function spending(model, month) {
  const totals={};
  for(const t of model.transactions) if(['expense','refund'].includes(t.kind) && t.date.startsWith(month)) {
    const entity=t.expenseEntity||model.accounts.find(a=>a.id===t.entries[0].account).entity;
    for(const p of spendingParts(t)){const key=`${entity}: ${p.category}`;totals[key]=(totals[key]||0)+p.amount;}
  }
  return totals;
}
