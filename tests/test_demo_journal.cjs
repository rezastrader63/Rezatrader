const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function harness() {
  const storage = new Map();
  const elements = new Map();
  const make = id => ({
    id, value:'', innerHTML:'', textContent:'', listeners:{},
    classList:{add(){},remove(){}},
    addEventListener(type, fn){this.listeners[type]=fn;},
    reset(){},
    click(){this.clicked=true;}
  });
  const get = id => {
    if (!elements.has(id)) elements.set(id, make(id));
    return elements.get(id);
  };
  const queried = new Map();
  const document = {
    getElementById:get,
    querySelector(selector){
      if (!queried.has(selector)) queried.set(selector, make(selector));
      return queried.get(selector);
    },
    createElement:make
  };
  const context = {
    document, console,
    localStorage:{
      getItem:key=>storage.has(key)?storage.get(key):null,
      setItem:(key,value)=>storage.set(key,String(value))
    },
    URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
    Blob, Date, Math, Number, String, JSON, Set, Map,
    setTimeout:()=>0,
    confirm:()=>true
  };
  vm.runInNewContext(fs.readFileSync('demo-trades.js','utf8'),context);
  return {get,storage,queried,querySelector:document.querySelector};
}

test('MT5 demo journal validates direction and records manual demo trades',()=>{
  const h=harness();
  const form=h.get('mt5DemoForm');
  h.get('mt5Symbol').value='XAUUSD';
  h.get('mt5Direction').value='BUY';
  h.get('mt5Volume').value='0.01';
  h.get('mt5Entry').value='2000';
  h.get('mt5Stop').value='2010';
  h.get('mt5Target').value='2020';
  h.get('mt5Ticket').value='12345678';
  h.get('mt5ExecutedConfirm').checked=true;
  let prevented=false;
  form.listeners.submit({preventDefault(){prevented=true;},target:form});
  assert.equal(prevented,true);
  assert.equal(JSON.parse(h.storage.get('rtpro_mt5_demo_trades')||'[]').length,0);
  h.get('mt5Stop').value='1990';
  h.get('mt5Target').value='2020';
  form.listeners.submit({preventDefault(){},target:form});
  const trades=JSON.parse(h.storage.get('rtpro_mt5_demo_trades'));
  assert.equal(trades.length,1);
  assert.equal(trades[0].brokerServer,'MetaQuotes-Demo');
  assert.equal(trades[0].status,'OPEN');
  assert.equal(trades[0].volume,0.01);
  assert.equal(trades[0].ticket,'12345678');
  assert.equal(trades[0].executionConfirmed,true);
});

test('closing a demo trade records R and broker P/L separately',()=>{
  const h=harness();
  const form=h.get('mt5DemoForm');
  Object.assign(h.get('mt5Symbol'),{value:'XAUUSD'});
  Object.assign(h.get('mt5Direction'),{value:'BUY'});
  Object.assign(h.get('mt5Volume'),{value:'0.01'});
  Object.assign(h.get('mt5Entry'),{value:'2000'});
  Object.assign(h.get('mt5Stop'),{value:'1990'});
  Object.assign(h.get('mt5Target'),{value:'2020'});
  Object.assign(h.get('mt5Ticket'),{value:'87654321'});
  Object.assign(h.get('mt5ExecutedConfirm'),{checked:true});
  form.listeners.submit({preventDefault(){},target:form});
  const card=h.get('mt5DemoList').innerHTML;
  const id=card.match(/data-close="([^"]+)"/)[1];
  h.querySelector('[data-exit="'+id+'"]').value='2025';
  h.querySelector('[data-pnl="'+id+'"]').value='25.50';
  h.querySelector('[data-reason="'+id+'"]').value='TP';
  const button={dataset:{close:id},closest(selector){return selector==='[data-close]'?this:null;}};
  h.get('mt5DemoList').listeners.click({target:{closest:selector=>button.closest(selector)}});
  const trades=JSON.parse(h.storage.get('rtpro_mt5_demo_trades'));
  assert.equal(trades[0].status,'CLOSED');
  assert.equal(trades[0].resultR,2.5);
  assert.equal(trades[0].netProfit,25.5);
  assert.equal(trades[0].closeReason,'TP');
  assert.match(h.get('mt5DemoStats').innerHTML,/100%/);
  assert.match(h.get('mt5DemoStats').innerHTML,/2\.5R/);
});

test('demo journal refuses missing execution confirmation, oversized lot and duplicate ticket',()=>{
  const h=harness();
  const form=h.get('mt5DemoForm');
  Object.assign(h.get('mt5Symbol'),{value:'EURUSD'});
  Object.assign(h.get('mt5Direction'),{value:'BUY'});
  Object.assign(h.get('mt5Volume'),{value:'0.01'});
  Object.assign(h.get('mt5Entry'),{value:'1.1000'});
  Object.assign(h.get('mt5Stop'),{value:'1.0950'});
  Object.assign(h.get('mt5Target'),{value:'1.1100'});
  Object.assign(h.get('mt5Ticket'),{value:'11223344'});
  form.listeners.submit({preventDefault(){},target:form});
  assert.equal(JSON.parse(h.storage.get('rtpro_mt5_demo_trades')||'[]').length,0);
  h.get('mt5ExecutedConfirm').checked=true;
  h.get('mt5Volume').value='0.02';
  form.listeners.submit({preventDefault(){},target:form});
  assert.equal(JSON.parse(h.storage.get('rtpro_mt5_demo_trades')||'[]').length,0);
  h.get('mt5Volume').value='0.01';
  form.listeners.submit({preventDefault(){},target:form});
  assert.equal(JSON.parse(h.storage.get('rtpro_mt5_demo_trades')||'[]').length,1);
  form.listeners.submit({preventDefault(){},target:form});
  assert.equal(JSON.parse(h.storage.get('rtpro_mt5_demo_trades')||'[]').length,1);
});
