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
  let brokerQuoteConfirmed=false;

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
    brokerQuoteConfirmed=false;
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
    $('mt5CurrentQuote').value='';
    $('brokerQuoteStatus').textContent='قیمت اجرایی Ask/Bid را از MT5 وارد کن؛ تا آن زمان سفارش قابل کپی نیست.';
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
    if(!prepared||!brokerQuoteConfirmed)return '';
    return [
      'REZA TRADER · MT5 DEMO ORDER',
      'Account server: MetaQuotes-Demo',
      'Symbol: '+prepared.symbol+' (confirm exact broker symbol)',
      'Side: '+prepared.direction,
      'Volume: 0.01 lot',
      'Order type: Market (manual confirmation in MT5)',
      'Original scanner reference (not execution price): '+fmt(prepared.referenceEntry),
      'MT5 executable quote used for recalculation: '+fmt(prepared.brokerQuote),
      'Stop Loss recalculated from MT5 quote: '+fmt(prepared.stop),
      'Take Profit (final) recalculated: '+fmt(prepared.target),
      'TP1 (close 50% manually) recalculated: '+fmt(prepared.target1),
      'At TP1 move SL to actual entry fill (break-even) manually.',
      'Reference R:R: 1:'+prepared.riskReward.toFixed(2),
      'Important: quote can still move before submission. Recheck MT5 quote, symbol contract, SL/TP validity and margin immediately before submitting. This app has NOT sent an order.'
    ].join('\n');
  }


  $('applyBrokerQuote')?.addEventListener('click',()=>{
    if(!prepared){notify('ابتدا یک سیگنال واجد شرایط انتخاب کن.');return;}
    const current=Number($('mt5CurrentQuote').value);
    if(!Number.isFinite(current)||current<=0){notify('قیمت فعلی Ask/Bid در MT5 را وارد کن.');return;}
    const originalRisk=Math.abs(prepared.referenceEntry-(prepared.direction==='BUY'?prepared.stop:prepared.stop));
    const risk=originalRisk;
    const drift=Math.abs(current-prepared.referenceEntry);
    if(!Number.isFinite(risk)||risk<=0){notify('فاصله حد ضرر معتبر نیست.');return;}
    if(drift>risk*0.25){
      brokerQuoteConfirmed=false;
      $('brokerQuoteStatus').textContent='سیگنال منقضی شد: اختلاف قیمت MT5 بیش از ۲۵٪ فاصله حد ضرر اولیه است. این معامله را اجرا نکن.';
      notify('اختلاف قیمت زیاد است؛ این سیگنال برای ورود فعلی رد شد.');
      return;
    }
    const targetR=Math.abs(prepared.target-prepared.referenceEntry)/risk;
    if(prepared.direction==='BUY'){
      if(current<=prepared.stop){notify('قیمت فعلی از محدوده اعتبار سیگنال خرید خارج شده است.');return;}
      prepared.stop=current-risk;
      prepared.target1=current+risk;
      prepared.target=current+targetR*risk;
    }else{
      if(current>=prepared.stop){notify('قیمت فعلی از محدوده اعتبار سیگنال فروش خارج شده است.');return;}
      prepared.stop=current+risk;
      prepared.target1=current-risk;
      prepared.target=current-targetR*risk;
    }
    prepared.brokerQuote=current;
    prepared.riskReward=Math.abs(prepared.target-current)/Math.abs(current-prepared.stop);
    $('mt5Stop').value=fmt(prepared.stop);
    $('mt5Target').value=fmt(prepared.target);
    brokerQuoteConfirmed=true;
    $('brokerQuoteStatus').textContent='قیمت MT5 ثبت شد و SL/TP بر اساس همان قیمت دوباره محاسبه شد. پیش از ارسال در MT5 یک بار دیگر قیمت را کنترل کن.';
    notify('سطوح سفارش با قیمت فعلی MT5 تطبیق داده شد.');
  });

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
    brokerQuoteConfirmed=false;
    $('demoOrderPreview').hidden=true;
    $('demoOrderPreviewDetails').innerHTML='';
    $('mt5Entry').value='';$('mt5Stop').value='';$('mt5Target').value='';
    $('mt5Ticket').value='';$('mt5ExecutedConfirm').checked=false;
    notify('آماده‌سازی سفارش لغو شد.');
  });
})();
