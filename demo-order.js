(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
  const fmt = value => Number(value).toLocaleString('en-US',{maximumFractionDigits:8});
  const notify = message => {
    const toast=$('toast');
    if(!toast)return;
    toast.textContent=message;
    toast.classList.add('show');
    setTimeout(()=>toast.classList.remove('show'),2600);
  };
  let prepared=null;

  function openCount(){
    try{
      const items=JSON.parse(localStorage.getItem('rtpro_mt5_demo_trades')||'[]');
      return Array.isArray(items)?items.filter(t=>t&&t.status==='OPEN'):[];
    }catch(_){return [];}
  }

  function prepare(index){
    const results=window.RezaTraderDemo?.getScannerResults?.()||[];
    const r=results[Number(index)];
    if(!r||!['BUY','SELL'].includes(r.direction)||r.paper_test_eligible!==true||
       r.news_filter?.status!=='available'||r.news_filter?.blocked||r.quote_validation?.status!=='accepted'){
      notify('این نتیجه مجاز به آماده‌سازی سفارش دمو نیست؛ فیلتر خبر و آزمون تاریخی باید تأیید شده باشند.');
      return;
    }
    const rr=Number(r.risk_reward||0);
    const entry=Number(r.entry_reference),stop=Number(r.stop_loss),target1=Number(r.take_profit_1),target=Number(r.take_profit_2??r.take_profit);
    const valid=Number.isFinite(entry)&&Number.isFinite(stop)&&Number.isFinite(target1)&&Number.isFinite(target)&&entry>0&&stop>0&&target1>0&&target>0&&
      (r.direction==='BUY'?stop<entry&&target>entry:stop>entry&&target<entry);
    const risk=Math.abs(entry-stop),reward=Math.abs(target-entry);
    if(!valid||!risk||reward/risk<1.5||rr<1.5){
      notify('نسبت سود به زیان یا سطوح قیمت برای سفارش دمو کافی نیست.');
      return;
    }
    const opened=openCount();
    if(opened.length>=2){
      notify('حداکثر دو معامله باز دمو در این مرحله مجاز است.');
      return;
    }
    if(opened.some(t=>String(t.symbol).toUpperCase()===String(r.symbol).toUpperCase())){
      notify('برای این نماد از قبل یک معامله باز در ژورنال دمو وجود دارد.');
      return;
    }
    const tfMap={'5min':'M5','15min':'M15','30min':'M30','1h':'H1','4h':'H4'};
    const strategyMap={
      trend_pullback:'Trend Pullback',
      donchian_breakout:'Donchian Breakout',
      rsi_bollinger_reversion:'RSI/Bollinger Reversion'
    };
    prepared={
      symbol:String(r.symbol).toUpperCase(),
      direction:r.direction,
      volume:0.01,
      timeframe:tfMap[r.interval]||'M15',
      strategy:strategyMap[r.symbol_strategy]||'Manual / Other',
      referenceEntry:entry,
      stop,target1,target,
      riskReward:reward/risk,
      signalTime:r.signal_time||'',
      source:'Twelve Data / scanner reference'
    };
    $('mt5Symbol').value=prepared.symbol;
    $('mt5Direction').value=prepared.direction;
    $('mt5Volume').value='0.01';
    $('mt5Timeframe').value=prepared.timeframe;
    $('mt5Strategy').value=prepared.strategy;
    $('mt5Entry').value='';
    $('mt5Entry').placeholder='بعد از اجرا، قیمت واقعی Fill در MT5';
    $('mt5Stop').value=fmt(prepared.stop);
    $('mt5Target').value=fmt(prepared.target);
    $('mt5Ticket').value='';
    $('mt5ExecutedConfirm').checked=false;
    const box=$('demoOrderPreview');
    $('demoOrderPreviewDetails').innerHTML=
      '<div><small>نماد پیشنهادی</small><b>'+esc(prepared.symbol)+'</b></div>'+
      '<div><small>جهت</small><b>'+ (prepared.direction==='BUY'?'خرید':'فروش')+'</b></div>'+
      '<div><small>حجم آزمایشی</small><b>0.01 لات</b></div>'+
      '<div><small>قیمت مرجع، نه قیمت بروکر</small><b>'+esc(fmt(prepared.referenceEntry))+'</b></div>'+
      '<div><small>حد ضرر پیشنهادی</small><b>'+esc(fmt(prepared.stop))+'</b></div>'+
      '<div><small>هدف اول · بستن ۵۰٪</small><b>'+esc(fmt(prepared.target1))+'</b></div>'+
      '<div><small>هدف نهایی · خروج باقی‌مانده</small><b>'+esc(fmt(prepared.target))+'</b></div>'+
      '<div><small>نسبت سود به زیان محاسباتی</small><b>1 : '+esc(prepared.riskReward.toFixed(2))+'</b></div>'+
      '<div><small>تأییدهای لازم</small><b>خبر + Walk-forward</b></div>';
    box.hidden=false;
    window.RezaTraderDemo?.goTo?.('journal');
    setTimeout(()=>box.scrollIntoView({behavior:'smooth',block:'start'}),100);
    notify('سفارش فقط آماده شد؛ هنوز هیچ معامله‌ای در MT5 انجام نشده است.');
  }

  function orderText(){
    if(!prepared)return '';
    return [
      'REZA TRADER · MT5 DEMO ORDER',
      'Account server: MetaQuotes-Demo',
      'Symbol: '+prepared.symbol+' (confirm exact broker symbol)',
      'Side: '+prepared.direction,
      'Volume: 0.01 lot',
      'Order type: Market (manual confirmation in MT5)',
      'Reference price (NOT broker quote): '+fmt(prepared.referenceEntry),
      'Stop Loss: '+fmt(prepared.stop),
      'Take Profit (final): '+fmt(prepared.target),
      'TP1 (close 50% manually): '+fmt(prepared.target1),
      'At TP1 move SL to actual entry fill (break-even) manually.',
      'Reference R:R: 1:'+prepared.riskReward.toFixed(2),
      'Important: confirm current MT5 quote, symbol contract, SL/TP validity and margin before submitting. This app has NOT sent an order.'
    ].join('\n');
  }

  $('scannerResults')?.addEventListener('click',event=>{
    const button=event.target.closest('[data-prepare-demo]');
    if(button)prepare(button.dataset.prepareDemo);
  });

  $('copyDemoOrder')?.addEventListener('click',async()=>{
    const value=orderText();
    if(!value){notify('ابتدا یک سیگنال واجد شرایط انتخاب کن.');return;}
    try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);
      else{
        const area=document.createElement('textarea');
        area.value=value;area.style.position='fixed';area.style.opacity='0';
        document.body.appendChild(area);area.select();
        if(!document.execCommand('copy'))throw new Error('copy failed');
        area.remove();
      }
      notify('مشخصات سفارش کپی شد؛ در MT5 دمو بررسی کن.');
    }catch(_){notify('کپی خودکار ممکن نشد؛ مقادیر روی همین صفحه قابل مشاهده‌اند.');}
  });

  $('cancelDemoOrder')?.addEventListener('click',()=>{
    prepared=null;
    $('demoOrderPreview').hidden=true;
    $('demoOrderPreviewDetails').innerHTML='';
    $('mt5Entry').value='';$('mt5Stop').value='';$('mt5Target').value='';
    $('mt5Ticket').value='';$('mt5ExecutedConfirm').checked=false;
    notify('آماده‌سازی سفارش لغو شد.');
  });
})();
