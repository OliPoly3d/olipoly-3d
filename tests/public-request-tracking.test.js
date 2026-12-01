const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const nodes = new Map();
function node() {
  const classes = new Set();
  return {textContent:'',style:{},parentElement:{classList:{toggle(name,on){this[name]=on;}}},classList:{add(...names){names.forEach(n=>classes.add(n));},remove(...names){names.forEach(n=>classes.delete(n));},toggle(name,on){on?classes.add(name):classes.delete(name);},contains:n=>classes.has(n)},addEventListener(){}};
}
const getNode=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
const context={document:{getElementById:getNode,querySelector:selector=>getNode(selector),querySelectorAll:()=>[]},window:{OliPolyWorkflow:require('../js/workflow-status.js'),location:{search:''}},URLSearchParams,Intl,Date};
vm.createContext(context);
const html=fs.readFileSync('track.html','utf8');
vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],context);
for(const status of ['request_received','quote_in_preparation','quote_awaiting_approval','cancelled','archived']){
  vm.runInContext(`renderOrder({order_number:'OP-FIXTURE',status:'${status}'})`,context);
  assert.equal(getNode('viewTotal').parentElement.classList.hidden,true);
  assert.equal(getNode('viewPayment').parentElement.classList.hidden,true);
  assert.equal(getNode('paymentWrap').classList.contains('hidden'),true);
  assert.equal(getNode('.progress-wrap').classList.contains('hidden'),true);
  assert.match(getNode('viewStatusHeadline').textContent,/Request received|Quote in preparation|Quote awaiting approval|Project cancelled|Project archived/);
}
vm.runInContext("renderOrder({order_number:'OP-FIXTURE',status:'printing',payment_status:'paid',order_total:25,balance_amount:0})",context);
assert.equal(getNode('viewTotal').parentElement.classList.hidden,false);
assert.equal(getNode('.progress-wrap').classList.contains('hidden'),false);
assert.equal(getNode('viewStatusHeadline').textContent,'Printing');
assert.equal(getNode('viewTotal').textContent,'$25.00');
console.log('PASS: pre-acceptance and inactive history states hide payments and timeline; accepted lookup restores them.');
