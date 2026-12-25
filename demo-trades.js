(() => {
  'use strict';
  const KEY = 'rtpro_mt5_demo_trades';
  const $ = id => document.getElementById(id);
  const readTrades = () => {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (_) { return []; }
  };
  let trades = readTrades();
  const save = () => localStorage.setItem(KEY, JSON.stringify(trades));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
  const fmt = value => Number(value).toLocaleString('en-US', {maximumFractionDigits: 3});
  const notify = message => {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2200);
  };
  const closed = () => trades.filter(t => t.status === 'CLOSED');
  function render() {
    const done = closed();
    const wins = done.filter(t => Number(t.resultR) > 0).length;
    const netR = done.reduce((sum,t) => sum + Number(t.resultR || 0), 0);
    const knownPnl = done.filter(t => t.netProfit !== null && t.netProfit !== undefined);
    const netCash = knownPnl.reduce((sum,t) => sum + Number(t.netProfit || 0), 0);
    $('mt5DemoStats').innerHTML =
      '<div><small>کل معاملات</small><b>'+trades.length+'</b></div>'+
      '<div><small>باز</small><b>'+trades.filter(t=>t.status==='OPEN').length+'</b></div>'+
      '<div><small>وین‌ریت بسته‌شده</small><b>'+(done.length ? fmt(wins*100/done.length)+'%' : '--')+'</b></div>'+
      '<div><small>خالص نتیجه (R)</small><b>'+fmt(netR)+'R</b></div>'+
      '<div><small>سود/زیان ثبت‌شده MT5</small><b>'+(knownPnl.length ? fmt(netCash)+' USD' : '--')+'</b></div>';
    $('mt5DemoList').innerHTML = trades.length ? trades.map(t => {
      const side = t.direction === 'BUY' ? 'خرید' : 'فروش';
      const result = t.status === 'CLOSED'
        ? '<p class="demo-result">بسته‌شده · خروج '+esc(t.exit)+' · نتیجه '+fmt(t.resultR)+'R'+(t.netProfit !== null ? ' · سود/زیان MT5: '+fmt(t.netProfit)+' USD' : '')+'</p>'
        : '<div class="demo-close-row"><label>قیمت خروج<input inputmode="decimal" type="number" step="any" data-exit="'+esc(t.id)+'" placeholder="قیمت بسته‌شدن"></label><label>سود/زیان خالص MT5 (USD)<input inputmode="decimal" type="number" step="any" data-pnl="'+esc(t.id)+'" placeholder="اختیاری"></label><button class="primary-btn compact" data-close="'+esc(t.id)+'">ثبت بستن معامله</button></div>';
      return '<article class="demo-trade"><div class="demo-trade-head"><b>'+esc(t.symbol)+' · '+side+' · '+esc(t.volume)+' لات</b><span class="tag '+(t.status==='OPEN'?'amber-tag':'muted-tag')+'">'+(t.status==='OPEN'?'باز':'بسته')+'</span></div>'+
        '<small>ورود: '+esc(t.entry)+' · SL: '+esc(t.stop)+' · TP: '+esc(t.target)+(t.ticket?' · Ticket: '+esc(t.ticket):'')+'</small>'+
        '<small>'+esc(new Date(t.openedAt).toLocaleString())+'</small>'+result+'</article>';
    }).join('') : '<div class="empty-state">هنوز معامله دمو ثبت نشده است.</div>';
  }

  $('mt5DemoForm').addEventListener('submit', event => {
    event.preventDefault();
    const symbol = $('mt5Symbol').value;
    const direction = $('mt5Direction').value;
    const volume = Number($('mt5Volume').value);
    const entry = Number($('mt5Entry').value);
    const stop = Number($('mt5Stop').value);
    const target = Number($('mt5Target').value);
    const ticket = $('mt5Ticket').value.trim();
    if (![volume,entry,stop,target].every(Number.isFinite) || volume <= 0 || entry <= 0 || stop <= 0 || target <= 0) {
      notify('همه قیمت‌ها و حجم باید معتبر و مثبت باشند.'); return;
    }
    const valid = direction === 'BUY' ? stop < entry && target > entry : stop > entry && target < entry;
    if (!valid) { notify('جای حد ضرر و حد سود با جهت معامله سازگار نیست.'); return; }
    trades.unshift({
      id: 'mt5d-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),
      brokerServer: 'MetaQuotes-Demo', symbol, direction, volume, entry, stop, target,
      ticket, openedAt: new Date().toISOString(), status:'OPEN',
      exit:null, resultR:null, netProfit:null, closedAt:null
    });
    save(); render(); event.target.reset();
    $('mt5Volume').value = '0.01';
    notify('معامله دمو در ژورنال ثبت شد؛ سفارش در MT5 ثبت نشده است.');
  });

  $('mt5DemoList').addEventListener('click', event => {
    const button = event.target.closest('[data-close]');
    if (!button) return;
    const trade = trades.find(t => t.id === button.dataset.close);
    if (!trade || trade.status !== 'OPEN') return;
    const exitInput = document.querySelector('[data-exit="'+trade.id+'"]');
    const pnlInput = document.querySelector('[data-pnl="'+trade.id+'"]');
    const exit = Number(exitInput.value);
    const pnlText = pnlInput.value.trim();
    const netProfit = pnlText === '' ? null : Number(pnlText);
    if (!Number.isFinite(exit) || exit <= 0 || (netProfit !== null && !Number.isFinite(netProfit))) {
      notify('قیمت خروج معتبر وارد کن.'); return;
    }
    const risk = Math.abs(trade.entry-trade.stop);
    const move = trade.direction === 'BUY' ? exit-trade.entry : trade.entry-exit;
    trade.exit = exit;
    trade.resultR = Number((move/risk).toFixed(3));
    trade.netProfit = netProfit;
    trade.closedAt = new Date().toISOString();
    trade.status = 'CLOSED';
    save(); render();
    notify('خروج معامله دمو ثبت شد.');
  });

  $('mt5DemoExport').addEventListener('click', () => {
    const rows = [['server','symbol','direction','volume','entry','stop','target','exit','result_R','net_profit_USD','ticket','status','opened_at','closed_at']];
    trades.forEach(t => rows.push([t.brokerServer,t.symbol,t.direction,t.volume,t.entry,t.stop,t.target,t.exit ?? '',t.resultR ?? '',t.netProfit ?? '',t.ticket,t.status,t.openedAt,t.closedAt ?? '']));
    const csv = rows.map(row => row.map(v => '"'+String(v ?? '').replace(/"/g,'""')+'"').join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
    const a = document.createElement('a'); a.href=url; a.download='reza-trader-mt5-demo.csv'; a.click(); URL.revokeObjectURL(url);
  });
  render();
})();