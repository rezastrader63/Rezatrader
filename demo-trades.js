(() => {
  'use strict';
  const KEY = 'rtpro_mt5_demo_trades';
  const $ = id => document.getElementById(id);
  const isNum = n => Number.isFinite(Number(n));
  const readTrades = () => {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(value) ? value.filter(t => t && typeof t.id === 'string' &&
        ['OPEN','CLOSED'].includes(t.status) && ['BUY','SELL'].includes(t.direction) &&
        isNum(t.entry) && isNum(t.stop) && isNum(t.target) && isNum(t.volume)) : [];
    } catch (_) { return []; }
  };
  let trades = readTrades();
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
  const fmt = value => Number(value).toLocaleString('en-US', {maximumFractionDigits: 3});
  const notify = message => {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2600);
  };
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(trades)); return true; }
    catch (_) { notify('ذخیره‌سازی دستگاه ناموفق بود؛ از فضای خالی و پشتیبان اطمینان بگیر.'); return false; }
  };
  const closed = () => trades.filter(t => t.status === 'CLOSED').sort((a,b) => new Date(a.closedAt)-new Date(b.closedAt));
  function statsForClosed(done) {
    const values = done.map(t => Number(t.resultR || 0));
    const wins = values.filter(v => v > 0);
    const losses = values.filter(v => v < 0);
    let equity = 0, peak = 0, maxDD = 0;
    values.forEach(v => { equity += v; peak = Math.max(peak, equity); maxDD = Math.max(maxDD, peak-equity); });
    const grossWin = wins.reduce((a,b)=>a+b,0);
    const grossLoss = Math.abs(losses.reduce((a,b)=>a+b,0));
    return {
      winRate: done.length ? wins.length*100/done.length : 0,
      netR: values.reduce((a,b)=>a+b,0),
      expectancy: done.length ? values.reduce((a,b)=>a+b,0)/done.length : 0,
      pf: grossLoss ? grossWin/grossLoss : (grossWin ? Infinity : 0),
      maxDD
    };
  }
  function render() {
    const done = closed(), stats = statsForClosed(done);
    const knownPnl = done.filter(t => t.netProfit !== null && t.netProfit !== undefined && Number.isFinite(Number(t.netProfit)));
    const currencies = [...new Set(knownPnl.map(t => t.currency || 'USD'))];
    const netCash = knownPnl.reduce((sum,t) => sum + Number(t.netProfit || 0), 0);
    const cashText = knownPnl.length
      ? (currencies.length === 1 ? fmt(netCash)+' '+currencies[0] : 'چند ارز، جداگانه در فهرست')
      : '--';
    $('mt5DemoStats').innerHTML =
      '<div><small>کل معاملات</small><b>'+trades.length+'</b></div>'+
      '<div><small>باز</small><b>'+trades.filter(t=>t.status==='OPEN').length+'</b></div>'+
      '<div><small>وین‌ریت بسته‌شده</small><b>'+(done.length ? fmt(stats.winRate)+'%' : '--')+'</b></div>'+
      '<div><small>خالص نتیجه قیمتی</small><b>'+fmt(stats.netR)+'R</b></div>'+
      '<div><small>امید ریاضی</small><b>'+(done.length ? fmt(stats.expectancy)+'R' : '--')+'</b></div>'+
      '<div><small>Profit Factor</small><b>'+(done.length ? (stats.pf===Infinity?'∞':fmt(stats.pf)) : '--')+'</b></div>'+
      '<div><small>بیشترین افت سرمایه</small><b>'+(done.length ? fmt(stats.maxDD)+'R' : '--')+'</b></div>'+
      '<div><small>سود/زیان خالص ثبت‌شده MT5</small><b>'+cashText+'</b></div>';
    $('mt5DemoList').innerHTML = trades.length ? trades.map(t => {
      const side = t.direction === 'BUY' ? 'خرید' : 'فروش';
      const details = '<small>ورود: '+esc(t.entry)+' · SL: '+esc(t.stop)+' · TP: '+esc(t.target)+'</small>'+
        '<small>تایم‌فریم: '+esc(t.timeframe || '-')+' · استراتژی: '+esc(t.strategy || '-')+
        (t.ticket?' · Ticket: '+esc(t.ticket):'')+' · اجرای MT5 تأیید شده'+'</small>'+
        '<small>'+esc(new Date(t.openedAt).toLocaleString())+'</small>';
      const result = t.status === 'CLOSED'
        ? '<p class="demo-result">بسته‌شده · خروج '+esc(t.exit)+' · نتیجه قیمتی '+fmt(t.resultR)+'R'+
          (t.closeReason?' · علت: '+esc(t.closeReason):'')+
          (t.netProfit !== null && t.netProfit !== undefined ? ' · خالص MT5: '+fmt(t.netProfit)+' '+esc(t.currency || '') : '')+'</p>'
        : '<div class="demo-close-row"><label>قیمت خروج<input inputmode="decimal" type="number" step="any" data-exit="'+esc(t.id)+'" placeholder="قیمت بسته‌شدن"></label>'+
          '<label>خالص سود/زیان MT5<input inputmode="decimal" type="number" step="any" data-pnl="'+esc(t.id)+'" placeholder="اختیاری"></label>'+
          '<label>علت خروج<select data-reason="'+esc(t.id)+'"><option value="manual">دستی</option><option value="TP">حد سود</option><option value="SL">حد ضرر</option><option value="other">سایر</option></select></label>'+
          '<button class="primary-btn compact" data-close="'+esc(t.id)+'">ثبت بستن معامله</button></div>';
      return '<article class="demo-trade"><div class="demo-trade-head"><b>'+esc(t.symbol)+' · '+side+' · '+esc(t.volume)+' لات</b>'+
        '<span class="tag '+(t.status==='OPEN'?'amber-tag':'muted-tag')+'">'+(t.status==='OPEN'?'باز':'بسته')+'</span></div>'+
        details+result+'<div class="demo-card-actions"><button class="text-btn" data-delete="'+esc(t.id)+'">حذف از ژورنال</button></div>'+
        '</article>';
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
    const executedConfirm = $('mt5ExecutedConfirm').checked;
    const timeframe = $('mt5Timeframe').value;
    const strategy = $('mt5Strategy').value;
    const currency = $('mt5Currency').value.trim().toUpperCase() || 'USD';
    if (![volume,entry,stop,target].every(Number.isFinite) || volume !== 0.01 || entry <= 0 || stop <= 0 || target <= 0) {
      notify('در مرحله آزمایشی فقط حجم ۰٫۰۱ لات و قیمت‌های مثبت پذیرفته می‌شود.'); return;
    }
    if (!/^\\d{5,}$/.test(ticket)) {
      notify('شماره سفارش/پوزیشن واقعی MT5 را وارد کن.'); return;
    }
    if (!executedConfirm) {
      notify('ابتدا تأیید کن که معامله واقعاً در حساب MetaQuotes-Demo اجرا شده است.'); return;
    }
    if (trades.some(t => String(t.ticket) === ticket)) {
      notify('این شماره سفارش قبلاً در ژورنال ثبت شده است.'); return;
    }
    const valid = direction === 'BUY' ? stop < entry && target > entry : stop > entry && target < entry;
    if (!valid) { notify('جای حد ضرر و حد سود با جهت معامله سازگار نیست.'); return; }
    trades.unshift({
      id: 'mt5d-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),
      brokerServer: 'MetaQuotes-Demo', symbol, direction, volume, entry, stop, target,
      ticket, timeframe, strategy, currency, openedAt: new Date().toISOString(), status:'OPEN',
      executionConfirmed: true,
      exit:null, resultR:null, netProfit:null, closeReason:null, closedAt:null
    });
    if (!save()) return;
    render(); event.target.reset();
    $('mt5Volume').value = '0.01'; $('mt5Currency').value = currency;
    notify('اجرای تأییدشده MT5 در ژورنال ثبت شد.');
  });

  $('mt5DemoList').addEventListener('click', event => {
    const closeButton = event.target.closest('[data-close]');
    const deleteButton = event.target.closest('[data-delete]');
    if (deleteButton) {
      const trade = trades.find(t => t.id === deleteButton.dataset.delete);
      if (trade && confirm('این رکورد از ژورنال همین دستگاه حذف شود؟')) {
        trades = trades.filter(t => t.id !== trade.id);
        if (save()) render();
      }
      return;
    }
    if (!closeButton) return;
    const trade = trades.find(t => t.id === closeButton.dataset.close);
    if (!trade || trade.status !== 'OPEN') return;
    const exitInput = document.querySelector('[data-exit="'+trade.id+'"]');
    const pnlInput = document.querySelector('[data-pnl="'+trade.id+'"]');
    const reasonInput = document.querySelector('[data-reason="'+trade.id+'"]');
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
    trade.closeReason = reasonInput.value;
    trade.closedAt = new Date().toISOString();
    trade.status = 'CLOSED';
    if (save()) { render(); notify('خروج معامله دمو ثبت شد.'); }
  });

  $('mt5DemoExport').addEventListener('click', () => {
    const rows = [['server','symbol','direction','volume_lots','entry','stop','target','exit','price_result_R','net_profit','currency','close_reason','timeframe','strategy','ticket','status','opened_at','closed_at']];
    trades.forEach(t => rows.push([t.brokerServer,t.symbol,t.direction,t.volume,t.entry,t.stop,t.target,t.exit ?? '',t.resultR ?? '',t.netProfit ?? '',t.currency || '',t.closeReason || '',t.timeframe || '',t.strategy || '',t.ticket || '',t.status,t.openedAt,t.closedAt ?? '']));
    const csv = rows.map(row => row.map(v => '"'+String(v ?? '').replace(/"/g,'""')+'"').join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
    const a = document.createElement('a'); a.href=url; a.download='reza-trader-mt5-demo.csv'; a.click(); URL.revokeObjectURL(url);
  });

  $('mt5DemoBackup').addEventListener('click', () => {
    const payload = {format:'reza-trader-mt5-demo',version:1,exportedAt:new Date().toISOString(),trades};
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    const a=document.createElement('a'); a.href=url; a.download='reza-trader-mt5-demo-backup.json'; a.click(); URL.revokeObjectURL(url);
  });
  $('mt5DemoRestoreButton').addEventListener('click', () => $('mt5DemoRestoreFile').click());
  $('mt5DemoRestoreFile').addEventListener('change', async event => {
    const file=event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const payload=JSON.parse(await file.text());
      if (payload.format!=='reza-trader-mt5-demo' || payload.version!==1 || !Array.isArray(payload.trades)) throw new Error('format');
      const valid=payload.trades.filter(t=>t && typeof t.id==='string' && ['OPEN','CLOSED'].includes(t.status) &&
        ['BUY','SELL'].includes(t.direction) && isNum(t.entry) && isNum(t.stop) && isNum(t.target) &&
        isNum(t.volume) && Number(t.volume)>=0.01 && t.brokerServer==='MetaQuotes-Demo');
      if (valid.length!==payload.trades.length) throw new Error('records');
      if (!confirm('تعداد '+valid.length+' معامله معتبر بازیابی شود؟ رکوردهای هم‌شماره تکراری نمی‌شوند.')) return;
      const map=new Map(trades.map(t=>[t.id,t]));
      valid.forEach(t=>map.set(t.id,t));
      trades=[...map.values()].sort((a,b)=>String(b.openedAt).localeCompare(String(a.openedAt)));
      if (save()) { render(); notify('پشتیبان بازیابی شد.'); }
    } catch (_) { notify('فایل پشتیبان معتبر نیست یا قابل خواندن نیست.'); }
    finally { event.target.value=''; }
  });
  render();
})();