
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const read = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem('rtpro_' + k)) ?? d;
  } catch {
    return d;
  }
};

const write = (k, v) =>
  localStorage.setItem('rtpro_' + k, JSON.stringify(v));

let watch = read('watch', ['XAUUSD', 'EURUSD', 'GBPUSD', 'BTCUSD']);
let journal = read('journal', []);
let engine = false;
let refreshingMarkets = false;

const fa = n => Number(n).toLocaleString('fa-IR');

function toast(t) {
  const e = $('#toast');
  if (!e) return;
  e.textContent = t;
  e.classList.add('show');
  clearTimeout(window.rtToast);
  window.rtToast = setTimeout(() => e.classList.remove('show'), 2300);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function renderWatch() {
  const html = watch.map(s => `
    <div class="asset">
      <div class="asset-head">
        <b>${escapeHtml(s)}</b>
        <i class="symbol-dot"></i>
      </div>
      <span>در انتظار دریافت قیمت</span>
      <strong>--</strong>
    </div>
  `).join('');

  if ($('#watchlist')) $('#watchlist').innerHTML = html;
  if ($('#marketList')) {
    $('#marketList').innerHTML =
      '<div class="empty-state">برای دریافت بازارها، به‌روزرسانی را بزن.</div>';
  }
}

function renderJournal() {
  const html = journal.length
    ? journal.map(x => `
      <div class="entry">
        <div>
          <b>${escapeHtml(x.symbol)} · ${escapeHtml(x.timeframe || '')}</b>
          <small>
            ${escapeHtml(x.time)}
            ${x.entry ? ' · ورود مرجع: ' + escapeHtml(x.entry) : ''}
            ${x.paperEntry ? ' · ورود آزمایشی: ' + escapeHtml(x.paperEntry) : ''}
            ${x.stop ? ' · SL: ' + escapeHtml(x.stop) : ''}
            ${x.target ? ' · TP: ' + escapeHtml(x.target) : ''}
            ${x.paperExit != null ? ' · خروج آزمایشی: ' + escapeHtml(x.paperExit) : ''}
            <br>${escapeHtml(x.reason || 'بدون توضیح')}
            ${x.paperStatus ? '<br>آزمون کاغذی: ' + escapeHtml(({OPEN:'باز',WIN:'سود',LOSS:'ضرر',HISTORY_GAP:'فاصله داده',SKIPPED_GAP:'ورود لغو شد: گپ قیمت'})[x.paperStatus] || x.paperStatus) + (x.paperResultR != null ? ' · نتیجه: ' + escapeHtml(x.paperResultR) + 'R' : '') + (x.paperStatus==='OPEN' && x.paperUnrealizedR!=null ? ' · شناور: ' + escapeHtml(x.paperUnrealizedR) + 'R' : '') : ''}
          </small>
        </div>
        <span class="direction ${
          x.direction === 'BUY' ? 'buy' :
          x.direction === 'SELL' ? 'sell' : 'wait'
        }">
          ${
            x.direction === 'BUY' ? 'خرید' :
            x.direction === 'SELL' ? 'فروش' : 'انتظار'
          }
        </span>
      </div>
    `).join('')
    : 'هنوز موردی ثبت نشده است.';

  if ($('#journalList')) $('#journalList').innerHTML = html;
  if ($('#signalList')) {
    $('#signalList').innerHTML = journal.length
      ? html
      : '<div class="empty-state">هنوز تحلیلی ثبت نشده است.</div>';
  }

  if ($('#signalCount')) $('#signalCount').textContent = fa(journal.length);
  if ($('#journalTotal')) $('#journalTotal').textContent = fa(journal.length);
  if ($('#buyTotal')) {
    $('#buyTotal').textContent = fa(
      journal.filter(x => x.direction === 'BUY').length
    );
  }
  if ($('#sellTotal')) {
    $('#sellTotal').textContent = fa(
      journal.filter(x => x.direction === 'SELL').length
    );
  }
  const closedPaper = journal.filter(x => x.paperStatus === 'WIN' || x.paperStatus === 'LOSS');
  const paperWins = closedPaper.filter(x => x.paperStatus === 'WIN').length;
  const paperLosses = closedPaper.filter(x => x.paperStatus === 'LOSS').length;
  const paperNet = closedPaper.reduce((sum,x) => sum + Number(x.paperResultR || 0), 0);
  const grossWin = closedPaper.reduce((sum,x) => sum + Math.max(0,Number(x.paperResultR || 0)), 0);
  const grossLoss = closedPaper.reduce((sum,x) => sum + Math.max(0,-Number(x.paperResultR || 0)), 0);
  const paperSummary = $('#paperSummary');
  if (paperSummary) {
    const rate = closedPaper.length ? 100*paperWins/closedPaper.length : 0;
    const pf = grossLoss ? grossWin/grossLoss : (grossWin ? 99 : 0);
    paperSummary.innerHTML = '<b>آزمون کاغذی</b><p>بسته‌شده: '+fa(closedPaper.length)+' · وین‌ریت: '+fa(rate.toFixed(1))+'٪ · خالص: '+fa(paperNet.toFixed(2))+'R · PF: '+fa(pf.toFixed(2))+' · باز: '+fa(journal.filter(x=>x.paperStatus==='OPEN').length)+'</p>';
  }
}

function go(tab) {
  $$('.nav-item').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === tab)
  );
  $$('.page').forEach(p =>
    p.classList.toggle('active', p.id === tab)
  );
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$$('.nav-item').forEach(b =>
  b.addEventListener('click', () => go(b.dataset.tab))
);

$$('[data-goto]').forEach(b =>
  b.addEventListener('click', () => go(b.dataset.goto))
);

function addSymbol() {
  const s = prompt('نماد را وارد کن؛ مثال: USDJPY');
  if (!s) return;

  const v = s.toUpperCase().trim();

  if (!/^[A-Z0-9._-]{3,15}$/.test(v) || watch.includes(v)) {
    toast('نماد نامعتبر یا تکراری است');
    return;
  }

  watch.push(v);
  write('watch', watch);
  renderWatch();
  refreshQuotes();
  toast('نماد به واچ‌لیست اضافه شد');
}

$('#profileBtn')?.addEventListener('click',()=>toast('ورود کاربری و همگام‌سازی ابری هنوز راه‌اندازی نشده است.'));
$('#addSymbol')?.addEventListener('click', addSymbol);
$('#addSymbol2')?.addEventListener('click', addSymbol);

$('#engineToggle')?.addEventListener('click', () => {
  engine = !engine;
  $('#engineToggle').classList.toggle('on', engine);
  $('#engineToggle').setAttribute('aria-pressed', String(engine));
  toast(
    engine
      ? 'حالت نمایشی فعال شد؛ هیچ معامله واقعی اجرا نمی‌شود.'
      : 'موتور نمایشی متوقف شد'
  );
});

$('#killSwitch')?.addEventListener('click', () => {
  engine = false;
  $('#engineToggle')?.classList.remove('on');
  $('#engineToggle')?.setAttribute('aria-pressed', 'false');
  toast('حالت نمایشی متوقف شد؛ اجرای زنده غیرفعال است');
});

$('#saveSignal')?.addEventListener('click', () => {
  const entry = $('#sigEntry').value.trim();
  const stop = $('#sigStop').value.trim();
  const target = $('#sigTarget').value.trim();
  const direction = $('#sigDirection').value;
  const numericValues = [entry, stop, target].filter(Boolean).map(Number);

  if (numericValues.some(v => !Number.isFinite(v) || v <= 0)) {
    toast('قیمت‌های ورود، حد ضرر و حد سود باید عدد مثبت باشند');
    return;
  }
  if (entry && stop && direction === 'BUY' && Number(stop) >= Number(entry)) {
    toast('در سناریوی خرید، حد ضرر باید پایین‌تر از ورود باشد');
    return;
  }
  if (entry && stop && direction === 'SELL' && Number(stop) <= Number(entry)) {
    toast('در سناریوی فروش، حد ضرر باید بالاتر از ورود باشد');
    return;
  }
  if (entry && target && direction === 'BUY' && Number(target) <= Number(entry)) {
    toast('در سناریوی خرید، حد سود باید بالاتر از ورود باشد');
    return;
  }
  if (entry && target && direction === 'SELL' && Number(target) >= Number(entry)) {
    toast('در سناریوی فروش، حد سود باید پایین‌تر از ورود باشد');
    return;
  }

  const item = {
    localId: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8),
    symbol: $('#sigSymbol').value,
    timeframe: $('#sigTimeframe').value,
    direction,
    entry,
    stop,
    target,
    reason: $('#sigReason').value.trim(),
    time: new Date().toLocaleString('fa-IR')
  };

  journal.unshift(item);
  write('journal', journal);

  ['sigEntry', 'sigStop', 'sigTarget', 'sigReason'].forEach(id => {
    $('#' + id).value = '';
  });

  renderJournal();
  toast('تحلیل در ژورنال همین دستگاه ذخیره شد');
});

function calc() {
  const b = Number($('#riskBalance')?.value);
  const p = Number($('#riskPercent')?.value);
  const d = Number($('#stopDistance')?.value);
  const unitValue = Number($('#unitValuePerLot')?.value);
  const amount = b * p / 100;
  if (!Number.isFinite(amount) || b <= 0 || p <= 0 || p > 2 || d <= 0) {
    if ($('#riskAmount')) $('#riskAmount').textContent = '--';
    if ($('#lotOutput')) $('#lotOutput').textContent = 'مقادیر موجودی، درصد ریسک و فاصله حد ضرر را بررسی کن.';
    return;
  }
  if ($('#riskAmount')) $('#riskAmount').textContent = '$' + amount.toFixed(2);
  if ($('#lotOutput')) {
    if (Number.isFinite(unitValue) && unitValue > 0) {
      const lots = amount / (d * unitValue);
      $('#lotOutput').textContent = 'حجم محاسباتی: ' + lots.toFixed(3) + ' لات · بر اساس ارزش واردشده برای هر 1.0 تغییر قیمت';
    } else {
      $('#lotOutput').textContent = 'برای محاسبه حجم، ارزش هر واحد تغییر قیمت در قرارداد بروکر را وارد کن.';
    }
  }
}

$('#calcRisk')?.addEventListener('click', calc);

['riskBalance', 'riskPercent', 'stopDistance', 'unitValuePerLot'].forEach(id => {
  $('#' + id)?.addEventListener('input', calc);
});

$('#exportCsv')?.addEventListener('click', () => {
  const rows = [
    ['symbol', 'timeframe', 'direction', 'entry_reference', 'paper_entry', 'stop', 'target', 'paper_status', 'paper_exit', 'paper_result_R', 'strategy', 'time', 'reason'],
    ...journal.map(x => [
      x.symbol, x.timeframe, x.direction,
      x.entry, x.paperEntry, x.stop, x.target, x.paperStatus, x.paperExit, x.paperResultR, x.strategy, x.time, x.reason
    ])
  ];

  const csv = '\ufeff' + rows.map(r =>
    r.map(v => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(',')
  ).join('\n');

  const a = document.createElement('a');
  const u = URL.createObjectURL(
    new Blob([csv], { type: 'text/csv;charset=utf-8' })
  );

  a.href = u;
  a.download = 'reza-trader-journal.csv';
  a.click();

  setTimeout(() => URL.revokeObjectURL(u), 1000);
});

$('#clearJournal')?.addEventListener('click', () => {
  if (confirm('تمام سوابق ژورنال این دستگاه پاک شود؟')) {
    journal = [];
    write('journal', journal);
    renderJournal();
    toast('ژورنال پاک شد');
  }
});

$('#saveSettings')?.addEventListener('click', () => {
  write('settings', {
    name: $('#displayName').value,
    symbol: $('#defaultSymbol').value
  });
  toast('تنظیمات ذخیره شد');
});

const settings = read('settings', {});
if (settings.name && $('#displayName')) {
  $('#displayName').value = settings.name;
}
if (settings.symbol && $('#defaultSymbol')) {
  $('#defaultSymbol').value = settings.symbol;
}

if ($('#today')) {
  $('#today').textContent = new Intl.DateTimeFormat('fa-IR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  }).format(new Date());
}

renderWatch();
renderJournal();
calc();

// اتصال امن به سرور
const DEFAULT_API_BASE = 'https://reza-trader-api.onrender.com';
const apiRead = () => {
  const saved = String(read('apiBase', '') ?? '').trim().replace(/\/+$/, '');
  return saved || DEFAULT_API_BASE;
};

async function api(path, opts = {}) {
  const base = apiRead();

  if (!base) {
    throw new Error('ابتدا آدرس API سرور را در تنظیمات وارد کن.');
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(opts.headers || {})
  };

  const res = await fetch(base + path, { ...opts, headers, cache: 'no-store', credentials: 'omit' });
  const data = await res.json().catch(() => ({
    detail: 'پاسخ سرور قابل خواندن نیست'
  }));

  if (!res.ok) {
    throw new Error(data.detail || 'خطای ارتباط با سرور');
  }

  return data;
}

function showAccount(t) {
  const e = $('#accountStatus');
  if (e) e.textContent = t;
}

function setApiStatus(connected, message) {
  const led = $('#apiServerLed');
  const label = $('#apiServerStatus');
  if (led) led.classList.toggle('off', !connected);
  if (label) label.textContent = message;
}

function setProviderStatus(available, message) {
  const label = $('#settingsMarketStatus');
  if (label) label.textContent = message;
  if (label) label.classList.toggle('status-unavailable', !available);
}

function setFeedStatus(available, message) {
  const led = $('#marketFeedLed');
  const label = $('#marketFeedStatus');
  if (led) led.classList.toggle('off', !available);
  if (label) label.textContent = message;
}

const apiBaseInput = $('#apiBase');

if (apiBaseInput) {
  apiBaseInput.value = apiRead();

  apiBaseInput.addEventListener('change', () => {
    write('apiBase', apiBaseInput.value.trim().replace(/\/$/, ''));
    localStorage.removeItem('rtpro_authToken');
    showAccount('آدرس API ذخیره شد. اتصال بازار را بررسی کن.');
  });
}

$('#apiCheck')?.addEventListener('click', async () => {
  if (apiBaseInput) {
    write('apiBase', apiBaseInput.value.trim().replace(/\/$/, ''));
  }

  try {
    const d = await api('/api/health');
    showAccount(
      'سرور متصل است · نسخه ' + d.version +
      ' · سفارش واقعی: غیرفعال'
    );
    setApiStatus(true, 'متصل · نسخه ' + d.version);
    setProviderStatus(d.forex === 'enabled', d.forex === 'enabled' ? 'کلید قیمت فارکس فعال' : 'کلید Twelve Data لازم است');
    toast('اتصال سرور برقرار است');
  } catch (e) {
    showAccount(e.message);
    setApiStatus(false, 'قطع');
    setFeedStatus(false, 'داده در دسترس نیست');
    toast(e.message);
  }
});

// دریافت قیمت‌ها و فهرست پویای بازار
async function refreshQuotes() {
  if (refreshingMarkets) return;
  refreshingMarkets = true;

  const status = $('#feedStatus');
  const list = $('#marketList');

  if (status) status.textContent = 'در حال دریافت اطلاعات بازارها…';

  try {
    // دریافت فهرست رمزارزها و جفت‌ارزها
    const data = await api('/api/markets');
    const markets = Array.isArray(data.markets) ? data.markets : [];

    // Use prices already returned by the market catalog; avoid repeated provider calls.
    const marketMap = new Map(markets.map(x => [x.symbol, x]));
    const aliases = {
      BTCUSD: 'BTCUSDT', ETHUSD: 'ETHUSDT', BNBUSD: 'BNBUSDT',
      SOLUSD: 'SOLUSDT', XRPUSD: 'XRPUSDT', DOGEUSD: 'DOGEUSDT',
      LTCUSD: 'LTCUSDT', TONUSD: 'TONUSDT'
    };

    const watchResults = await Promise.all(
      watch.map(async symbol => {
        const marketSymbol = aliases[symbol] || symbol;
        const item = marketMap.get(marketSymbol);

        if (item && item.price != null && Number(item.price) > 0) {
          return {
            symbol, price: Number(item.price), source: item.source || 'API',
            change: item.change_pct, age: item.age_seconds, error: null
          };
        }

        if (!item) {
          try {
            const q = await api('/api/market/quote/' + encodeURIComponent(symbol));
            return {
              symbol, price: Number(q.price), source: q.source || 'API',
              change: q.change_pct, age: q.age_seconds, error: null
            };
          } catch (e) {
            return { symbol, price: null, source: '', change: null, age: null, error: e.message };
          }
        }

        return {
          symbol, price: null, source: item.source || '',
          change: item.change_pct, age: item.age_seconds,
          error: item.status === 'queued' ? 'در صف دریافت قیمت' :
            (item.error || 'قیمت هنوز دریافت نشده است')
        };
      })
    );


    // نمایش واچ‌لیست
    if ($('#watchlist')) {
      $('#watchlist').innerHTML = watchResults.map(x => `
        <div class="asset">
          <div class="asset-head">
            <b>${escapeHtml(x.symbol)}</b>
            <i class="symbol-dot"></i>
          </div>
          <span>${escapeHtml(x.error || x.source)}</span>
          <strong>${
            x.price == null || !Number.isFinite(x.price)
              ? '--'
              : x.price.toLocaleString('en-US', {
                  maximumFractionDigits: 8
                })
          }</strong>
        </div>
      `).join('');
    }

    // رمزارزهای نوبیتکس
    const crypto = markets
      .filter(x =>
        x.quote_currency === 'USDT' &&
        x.price != null &&
        Number(x.price) > 0
      )
      .sort((a, b) => String(a.symbol).localeCompare(String(b.symbol)));

    const cryptoRows = crypto.map(x => `
      <div class="market-row">
        <div>
          <b>${escapeHtml(x.base || x.symbol)}</b>
          <small>
            ${escapeHtml(x.symbol)} · نوبیتکس ·
            تغییر روزانه:
            ${
              x.change_pct == null
                ? '--'
                : Number(x.change_pct).toFixed(2) + '%'
            }
          </small>
        </div>
        <strong>
          ${Number(x.price).toLocaleString('en-US', {
            maximumFractionDigits: 8
          })}
        </strong>
      </div>
    `).join('');

    // فارکس و طلا
    const forex = markets.filter(x => x.source === 'Twelve Data');
    const providerErrors = data.provider_errors || {};

    const forexRows = forex.map(x => {
      const price = x.price != null && Number(x.price) > 0
        ? Number(x.price).toLocaleString('en-US', { maximumFractionDigits: 6 })
        : '--';

      let detail = x.status === 'available' || x.status === 'stale'
        ? 'Twelve Data'
        : x.status === 'queued'
          ? 'در صف دریافت قیمت'
          : 'برای قیمت زنده نیاز به کلید Twelve Data';

      if (x.age_seconds != null) {
        detail += ' · به‌روزرسانی ' +
          (x.age_seconds < 60 ? 'کمتر از یک دقیقه قبل' :
            fa(Math.floor(x.age_seconds / 60)) + ' دقیقه قبل');
      }
      if (x.error && x.price == null) detail = x.error;

      return `
        <div class="market-row">
          <div>
            <b>${escapeHtml(x.symbol)}</b>
            <small>${escapeHtml(detail)}</small>
          </div>
          <strong>${price}</strong>
        </div>
      `;
    }).join('');

    if (list) {
      const providerNotice = Object.entries(providerErrors).map(([provider, message]) =>
        '<div class="info-card"><b>اختلال منبع ' + escapeHtml(provider) + '</b><p>' + escapeHtml(message) + '</p></div>'
      ).join('');

      list.innerHTML = providerNotice + `
        <div class="section-label">
          رمزارزها · قیمت مرجع USDT · ${fa(crypto.length)} بازار
        </div>
        ${
          cryptoRows ||
          '<div class="empty-state">قیمت رمزارزها در دسترس نیست.</div>'
        }

        <div class="section-label">
          فارکس و طلا · ${fa(forex.length)} نماد
        </div>
        ${
          forexRows ||
          '<div class="empty-state">فهرست فارکس در دسترس نیست.</div>'
        }
      `;
    }

    setApiStatus(true, 'متصل');
    const hasFreshForex = forex.some(item =>
      item.price != null && Number(item.price) > 0 &&
      item.status === 'available' &&
      (item.age_seconds == null || item.age_seconds <= 900)
    );
    const hasLiveQuotes = crypto.some(item => item.price != null && Number(item.price) > 0) || hasFreshForex;
    setProviderStatus(hasFreshForex, hasFreshForex ? 'قیمت فارکس دریافت شد' : 'قیمت تازه فارکس در دسترس نیست');
    setFeedStatus(hasLiveQuotes, hasLiveQuotes ? 'داده معتبر دریافت شد' : 'قیمت تازه در دسترس نیست');
    if (status) {
      status.textContent =
        'آخرین به‌روزرسانی: ' +
        new Date().toLocaleTimeString('fa-IR') +
        ' · رمزارز: ' + fa(crypto.length) +
        ' · فارکس: ' + fa(forex.length);
    }

  } catch (e) {
    setApiStatus(false, 'قطع');
    setFeedStatus(false, 'قطع');
    if (status) status.textContent = 'خطا: ' + e.message;

    if (list) {
      list.innerHTML = `
        <div class="empty-state">
          دریافت بازار ناموفق بود: ${escapeHtml(e.message)}
        </div>
      `;
    }

    toast('دریافت اطلاعات بازار ناموفق بود');
  } finally {
    refreshingMarkets = false;
  }
}

$('#refreshQuotes')?.addEventListener('click', refreshQuotes);

// دریافت خودکار قیمت‌ها در شروع، بازگشت به اپ و هنگام فعال بودن صفحه
let marketRefreshTimer = null;
let marketRefreshKick = null;

function startMarketRefresh() {
  if (marketRefreshTimer) clearInterval(marketRefreshTimer);
  if (marketRefreshKick) clearTimeout(marketRefreshKick);

  // دریافت فوری در شروع؛ حتی اگر تنظیمات محلی قبلی خالی یا خراب باشد.
  if (navigator.onLine) refreshQuotes();

  // تازه‌سازی دوره‌ای در زمان فعال بودن اپ
  marketRefreshTimer = setInterval(() => {
    if (!document.hidden && navigator.onLine) refreshQuotes();
  }, 60000);
}

if (apiBaseInput) {
  apiBaseInput.addEventListener('change', () => {
    write('apiBase', apiBaseInput.value.trim().replace(/\/$/, ''));
    startMarketRefresh();
  });
}

window.addEventListener('online', startMarketRefresh);
window.addEventListener('focus', () => {
  if (!document.hidden && navigator.onLine) refreshQuotes();
});
window.addEventListener('pageshow', () => {
  if (navigator.onLine) startMarketRefresh();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && navigator.onLine) refreshQuotes();
});

// اجرای قطعی اولین دریافت پس از بارگذاری اسکریپت
startMarketRefresh();

// تحلیل تکنیکال
function renderCandles(candles) {
  const box = $('#priceChart');
  if (!box || !candles.length) return;
  const width = 900, height = 300, pad = 18;
  const values = candles.flatMap(c => [c.high, c.low]);
  const max = Math.max(...values), min = Math.min(...values);
  const range = max - min || 1;
  const y = v => pad + (max - v) / range * (height - 2 * pad);
  const slot = (width - 2 * pad) / candles.length;
  const bodyW = Math.max(2, Math.min(9, slot * .58));
  const shapes = candles.map((c, i) => {
    const x = pad + i * slot + slot / 2;
    const up = c.close >= c.open;
    const top = y(Math.max(c.open, c.close));
    const bottom = y(Math.min(c.open, c.close));
    const color = up ? '#42d8b1' : '#ff7183';
    return '<line x1="' + x + '" y1="' + y(c.high) + '" x2="' + x + '" y2="' + y(c.low) + '" stroke="' + color + '" stroke-width="1.3"/><rect x="' + (x-bodyW/2) + '" y="' + top + '" width="' + bodyW + '" height="' + Math.max(1.5,bottom-top) + '" rx="1" fill="' + color + '"/>';
  }).join('');
  const grid = [0,1,2,3].map(i => { const gy = pad + i*(height-2*pad)/3; return '<line x1="' + pad + '" y1="' + gy + '" x2="' + (width-pad) + '" y2="' + gy + '" stroke="#26364c" stroke-dasharray="4 5"/>'; }).join('');
  box.innerHTML = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="نمودار کندلی">' + grid + shapes + '</svg>';
}

async function loadChart(symbol, interval) {
  const status = $('#chartStatus');
  if (status) status.textContent = 'در حال دریافت کندل‌ها…';
  const d = await api('/api/candles?symbol=' + encodeURIComponent(symbol) + '&interval=' + encodeURIComponent(interval) + '&outputsize=100');
  renderCandles(d.candles || []);
  if (status) status.textContent = fa((d.candles || []).length) + ' کندل · ' + symbol + ' · ' + interval;
}

$('#runAnalysis')?.addEventListener('click', async () => {
  const box = $('#analysisResult');
  if (!box) return;
  box.textContent = 'در حال دریافت کندل و تحلیل…';
  const s = $('#autoSymbol').value, iv = $('#autoInterval').value;
  try {
    const results = await Promise.all([api('/api/analysis/' + encodeURIComponent(s) + '?interval=' + encodeURIComponent(iv)), loadChart(s, iv)]);
    const d = results[0];
    const direction = d.direction === 'BUY' ? 'خرید' : d.direction === 'SELL' ? 'فروش' : 'انتظار';
    const price = v => v == null ? '—' : Number(v).toLocaleString('en-US', {maximumFractionDigits:6});
    box.innerHTML = '<b>' + escapeHtml(s) + ' · ' + direction + ' · امتیاز ' + fa(d.score) + '/100</b>' +
      '<p>قیمت: ' + price(d.last_price) + ' · RSI: ' + price(d.rsi14) + '</p>' +
      '<p>EMA20: ' + price(d.ema20) + ' · EMA50: ' + price(d.ema50) + ' · ATR: ' + price(d.atr14) + '</p>' +
      (d.direction === 'WAIT' ? '<p>شرایط ورود کامل نیست؛ فعلاً معامله‌ای پیشنهاد نمی‌شود.</p>' : '<p>ورود: ' + price(d.entry) + ' · حد ضرر: ' + price(d.stop_loss) + ' · حد سود: ' + price(d.take_profit) + ' · نسبت سود به زیان: 1:' + price(d.risk_reward) + '</p>') +
      '<small>' + escapeHtml(d.reason) + '<br>' + escapeHtml(d.warning) + '</small>' +
      '<div class="form-actions"><button type="button" class="primary-btn compact" id="saveAutoAnalysis">ذخیره این تحلیل در ژورنال</button></div>';

    $('#saveAutoAnalysis')?.addEventListener('click', () => {
      const item = {
        localId: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8),
        symbol: s,
        timeframe: iv,
        direction: d.direction,
        entry: d.entry == null ? '' : String(d.entry),
        stop: d.stop_loss == null ? '' : String(d.stop_loss),
        target: d.take_profit == null ? '' : String(d.take_profit),
        reason: 'تحلیل خودکار: ' + d.reason + ' | امتیاز: ' + d.score + '/100',
        time: new Date().toLocaleString('fa-IR')
      };
      journal.unshift(item);
      write('journal', journal);
      renderJournal();
      toast('تحلیل خودکار در ژورنال همین دستگاه ذخیره شد');
    });
  } catch(e) { box.textContent = e.message; if ($('#chartStatus')) $('#chartStatus').textContent = 'دریافت نمودار/تحلیل ناموفق بود.'; }
});
// ژورنال در این نسخه به‌صورت محلی روی دستگاه نگهداری می‌شود.


// اسکن چندنمادی کنترل‌شده؛ بدون سفارش‌گذاری و بدون اجرای خودکار
let scannerResults = [];
let scannerBusy = false;
const scannerSupported = new Set([
  'XAUUSD','EURUSD','GBPUSD','USDJPY','AUDUSD','USDCAD','USDCHF','NZDUSD',
  'EURGBP','EURJPY','EURCHF','EURAUD','EURCAD','EURNZD','GBPJPY','GBPCHF',
  'GBPAUD','GBPCAD','GBPNZD','AUDJPY','AUDCAD','AUDCHF','AUDNZD',
  'CADJPY','CHFJPY','NZDJPY','NZDCAD','NZDCHF',
  'BTCUSD','ETHUSD','BNBUSD','SOLUSD','XRPUSD','DOGEUSD','LTCUSD','TONUSD'
]);
const scannerDelay = ms => new Promise(resolve => setTimeout(resolve, ms));
const priceText = value => value == null ? '—' : Number(value).toLocaleString('en-US',{maximumFractionDigits:8});
function renderScannerResults(){
  const target=$('#scannerResults');
  if(!target)return;
  if(!scannerResults.length){
    target.innerHTML='<div class="empty-state">نتیجه‌ای برای نمایش وجود ندارد.</div>';
    return;
  }
  const familyName=name=>({
    trend_pullback:'ادامه روند و پولبک',
    donchian_breakout:'شکست کانال دونچیان',
    rsi_bollinger_reversion:'بازگشت به میانگین RSI/بولینگر'
  }[name]||name||'—');
  target.innerHTML=scannerResults.map(r=>{
    const label=r.direction==='BUY'?'خرید':r.direction==='SELL'?'فروش':r.error?'خطا':'انتظار';
    const cls=r.direction==='BUY'?'buy':r.direction==='SELL'?'sell':'wait';
    const wf=r.walk_forward||{};
    return '<article class="scanner-result"><div class="scanner-result-head"><b>'+escapeHtml(r.symbol)+'</b><span class="direction '+cls+'">'+label+'</span></div>'+
      (r.error?'<p>'+escapeHtml(r.error)+'</p>':
      '<div class="scanner-stats"><span>استراتژی <b>'+escapeHtml(familyName(r.symbol_strategy))+'</b></span><span>وین‌ریت آزمون <b>'+fa(wf.test_win_rate||0)+'٪</b></span><span>PF <b>'+fa(wf.test_profit_factor||0)+'</b></span><span>تعداد آزمون <b>'+fa(wf.test_trades||0)+'</b></span><span>خالص R <b>'+fa(wf.test_net_r||0)+'</b></span></div>'+
      '<p>'+escapeHtml(r.reason||'')+'</p>'+
      (r.direction==='WAIT'?'<small>فیلترهای کیفیت یا شرط ورود برقرار نیست؛ سیگنال صادر نشد.</small>':'<div class="scanner-levels"><span>ورود مرجع <b>'+priceText(r.entry_reference)+'</b></span><span>حد ضرر <b>'+priceText(r.stop_loss)+'</b></span><span>حد سود <b>'+priceText(r.take_profit)+'</b></span></div>'))+
      '</article>';
  }).join('');
  const save=$('#saveScannerSignals');
  if(save)save.disabled=!scannerResults.some(r=>!r.error&&(r.direction==='BUY'||r.direction==='SELL'));
}
$('#runScanner')?.addEventListener('click',async()=>{
  if(scannerBusy)return;
  const progress=$('#scannerProgress');
  const button=$('#runScanner');
  const interval=$('#scannerInterval')?.value||'15min';
  const symbols=[...new Set(watch)].filter(s=>scannerSupported.has(s)).slice(0,4);
  if(!symbols.length){
    toast('واچ‌لیست نماد پشتیبانی‌شده‌ای برای تحلیل ندارد');
    return;
  }
  scannerBusy=true;
  button.disabled=true;
  button.textContent='اسکن در حال اجرا…';
  scannerResults=[];
  renderScannerResults();
  for(let i=0;i<symbols.length;i++){
    const symbol=symbols[i];
    if(progress)progress.textContent='در حال تحلیل '+symbol+' · '+fa(i+1)+' از '+fa(symbols.length)+' · لطفاً صفحه را باز نگه دار.';
    try{
      const data=await api('/api/ai/signal/'+encodeURIComponent(symbol)+'?interval='+encodeURIComponent(interval)+'&cost_bps=4');
      scannerResults.push({...data,symbol,interval,error:null});
    }catch(error){
      scannerResults.push({symbol,interval,error:error.message});
    }
    renderScannerResults();
    if(i<symbols.length-1) await scannerDelay(8000);
  }
  const actionable=scannerResults.filter(r=>!r.error&&(r.direction==='BUY'||r.direction==='SELL')).length;
  if(progress)progress.textContent='اسکن تمام شد · '+fa(scannerResults.length)+' نماد بررسی شد · '+fa(actionable)+' نتیجه خرید/فروش · '+new Date().toLocaleTimeString('fa-IR');
  scannerBusy=false;
  button.disabled=false;
  button.textContent='اسکن دوباره';
});
$('#saveScannerSignals')?.addEventListener('click',()=>{
  const actionable=scannerResults.filter(r=>!r.error&&(r.direction==='BUY'||r.direction==='SELL'));
  if(!actionable.length){toast('سیگنال خرید یا فروش معتبری برای ذخیره نیست');return;}
  const existing=new Set(journal.map(x=>x.scannerKey).filter(Boolean));
  let added=0;
  actionable.forEach(r=>{
    const key=[r.symbol,r.interval,r.direction,String(r.entry_reference)].join('|');
    if(existing.has(key))return;
    journal.unshift({
      localId:String(Date.now())+'-'+Math.random().toString(36).slice(2,8),
      scannerKey:key,
      symbol:r.symbol,
      timeframe:r.interval,
      direction:r.direction,
      entry:r.entry_reference==null?'':String(r.entry_reference),
      stop:r.stop_loss==null?'':String(r.stop_loss),
      target:r.take_profit==null?'':String(r.take_profit),
      reason:'اسکن چنداستراتژی · '+(r.symbol_strategy||'')+' · وین‌ریت آزمون '+(r.walk_forward?.test_win_rate??'—')+'٪ · PF '+(r.walk_forward?.test_profit_factor??'—')+' · '+(r.reason||''),
      time:new Date().toLocaleString('fa-IR'),
      signalTime:r.signal_time,
      riskDistance:r.risk_distance,
      costBps:4,
      strategy:r.symbol_strategy,
      paperStatus:'OPEN',
      paperResultR:null
    });
    added++;
  });
  write('journal',journal);
  renderJournal();
  toast(added?fa(added)+' تحلیل به ژورنال اضافه شد':'این نتایج قبلاً ذخیره شده‌اند');
});


// Multi-strategy walk-forward research; no live orders.
$('#runAiBacktest')?.addEventListener('click',async()=>{
  const button=$('#runAiBacktest');
  const status=$('#aiStatus');
  const output=$('#aiResults');
  if(button.disabled)return;
  button.disabled=true;
  button.textContent='در حال اجرای Walk-forward…';
  if(status)status.textContent='سه خانواده استراتژی روی بخش‌های زمانی جداگانه ارزیابی می‌شوند. لطفاً صفحه را باز نگه دار.';
  if(output)output.innerHTML='';
  try{
    const symbol=$('#aiSymbol')?.value||'XAUUSD';
    const interval=$('#aiInterval')?.value||'15min';
    const cost=Math.max(0,Math.min(200,Number($('#aiCostBps')?.value||4)));
    const result=await api('/api/ai/walk-forward/'+encodeURIComponent(symbol)+'?interval='+encodeURIComponent(interval)+'&cost_bps='+encodeURIComponent(cost));
    if(status)status.textContent='آزمون تمام شد · '+fa(result.candles)+' کندل · '+fa(result.folds)+' بازه مستقل · '+fa(result.test_trades)+' معامله خارج از نمونه';
    if(output){
      const strategyName=name=>({
        trend_pullback:'ادامه روند و پولبک',
        donchian_breakout:'شکست کانال دونچیان',
        rsi_bollinger_reversion:'بازگشت به میانگین RSI و باند بولینگر'
      }[name]||name);
      const rows=(result.fold_results||[]).map((fold,i)=>{
        const m=fold.test_metrics||{};
        return '<tr><td>'+fa(i+1)+'</td><td>'+escapeHtml(strategyName(fold.selected_strategy))+'</td><td>'+fa(m.trades||0)+'</td><td>'+fa(m.win_rate||0)+'٪</td><td>'+fa(m.net_r||0)+'</td><td>'+fa(m.profit_factor||0)+'</td></tr>';
      }).join('');
      output.innerHTML='<div class="ai-metrics">'+
       '<div><small>وین‌ریت کل آزمون</small><b>'+fa(result.test_win_rate||0)+'٪</b></div>'+
       '<div><small>تعداد معاملات آزمون</small><b>'+fa(result.test_trades||0)+'</b></div>'+
       '<div><small>فاکتور سود کل</small><b>'+fa(result.test_profit_factor||0)+'</b></div>'+
       '<div><small>سود خالص کل (R)</small><b>'+fa(result.test_net_r||0)+'</b></div>'+
       '<div><small>بیشترین افت یک بازه (R)</small><b>'+fa(result.max_fold_drawdown_r||0)+'</b></div>'+
       '<div><small>هزینه فرضی رفت‌وبرگشت</small><b>'+fa(result.cost_bps_round_trip||0)+' bps</b></div></div>'+
       '<div class="ai-parameters">روش آزمون: انتخاب استراتژی فقط با داده‌های گذشته، سپس ارزیابی روی بازه بعدی که در انتخاب استفاده نشده است.</div>'+
       '<div class="ai-table-wrap"><table class="ai-table"><thead><tr><th>بازه</th><th>استراتژی منتخب</th><th>تعداد</th><th>وین‌ریت</th><th>خالص R</th><th>PF</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
       '<div class="ai-verdict">'+(result.paper_test_eligible?'حداقل شروط آماری اولیه برای ورود به آزمون کاغذی را پاس کرده است؛ هنوز مجوز معامله نیست.':'حداقل شروط اولیه آزمون کاغذی را پاس نکرده است؛ فعلاً رد می‌شود.')+'</div>'+
       '<p class="scanner-note">'+escapeHtml(result.warning||'')+'</p>';
    }
  }catch(error){
    if(status)status.textContent='ارزیابی انجام نشد: '+error.message;
  }finally{
    button.disabled=false;
    button.textContent='اجرای دوباره Walk-forward';
  }
});


$('#updatePaperTrades')?.addEventListener('click',async()=>{
  const button=$('#updatePaperTrades');
  if(button.disabled)return;
  const openTrades=journal.filter(x=>x.paperStatus==='OPEN'&&x.signalTime&&x.entry&&x.stop&&x.target&&x.riskDistance);
  if(!openTrades.length){toast('معامله آزمایشی بازی برای بررسی وجود ندارد');return;}
  button.disabled=true;
  button.textContent='در حال بررسی نتایج…';
  let updated=0;
  try{
    const groups=new Map();
    openTrades.forEach(trade=>{
      const key=trade.symbol+'|'+trade.timeframe;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(trade);
    });
    for(const [key,trades] of groups){
      const [symbol,interval]=key.split('|');
      const data=await api('/api/candles?symbol='+encodeURIComponent(symbol)+'&interval='+encodeURIComponent(interval)+'&outputsize=5000');
      const candles=data.candles||[];
      trades.forEach(trade=>{
        if(candles.length && String(trade.signalTime)<String(candles[0].datetime)){
          trade.paperStatus='HISTORY_GAP';
          trade.paperLastCheckedAt=new Date().toISOString();
          return;
        }
        const future=candles.filter(c=>String(c.datetime)>String(trade.signalTime));
        let closed=false,barsProcessed=0;
        for(const bar of future){
          barsProcessed++;
          if(trade.paperEntry==null){
            const nextOpen=Number(bar.open), plannedStop=Number(trade.stop), plannedTarget=Number(trade.target);
            const invalidGap=trade.direction==='BUY'?(nextOpen<=plannedStop||nextOpen>=plannedTarget):(nextOpen>=plannedStop||nextOpen<=plannedTarget);
            if(invalidGap){trade.paperStatus='SKIPPED_GAP';trade.paperExitTime=bar.datetime;closed=true;break;}
            trade.paperEntry=nextOpen;
            trade.paperRiskDistance=Math.abs(trade.paperEntry-Number(trade.stop));
            if(!Number.isFinite(trade.paperRiskDistance)||trade.paperRiskDistance<=0){trade.paperStatus='HISTORY_GAP';closed=true;break;}
          }
          const entry=Number(trade.paperEntry),stop=Number(trade.stop),target=Number(trade.target);
          let exit=null,status=null;
          if(trade.direction==='BUY'){
            if(bar.open<=stop){exit=Number(bar.open);status='LOSS';}
            else if(bar.open>=target){exit=target;status='WIN';}
            else if(bar.low<=stop){exit=stop;status='LOSS';}
            else if(bar.high>=target){exit=target;status='WIN';}
          }else if(trade.direction==='SELL'){
            if(bar.open>=stop){exit=Number(bar.open);status='LOSS';}
            else if(bar.open<=target){exit=target;status='WIN';}
            else if(bar.high>=stop){exit=stop;status='LOSS';}
            else if(bar.low<=target){exit=target;status='WIN';}
          }
          if(status){
            const gross=trade.direction==='BUY'?exit-entry:entry-exit;
            trade.paperStatus=status;
            trade.paperExit=exit;
            trade.paperExitTime=bar.datetime;
            const cost=entry*(Number(trade.costBps||0)/10000);
            trade.paperResultR=Number(((gross-cost)/Number(trade.paperRiskDistance)).toFixed(3));
            trade.paperExitReason='STOP_OR_TARGET';
            closed=true;updated++;break;
          }
          if(barsProcessed>=24){
            const exit=Number(bar.close);
            const gross=trade.direction==='BUY'?exit-Number(trade.paperEntry):Number(trade.paperEntry)-exit;
            const cost=Number(trade.paperEntry)*(Number(trade.costBps||0)/10000);
            trade.paperResultR=Number(((gross-cost)/Number(trade.paperRiskDistance)).toFixed(3));
            trade.paperStatus=trade.paperResultR>0?'WIN':'LOSS';
            trade.paperExit=exit;
            trade.paperExitTime=bar.datetime;
            trade.paperExitReason='TIME';
            closed=true;updated++;break;
          }
        }
        if(!closed&&future.length){
          const last=future[future.length-1];
          const mark=Number(last.close);
          const paperEntry=Number(trade.paperEntry??trade.entry);
          const riskUnit=Number(trade.paperRiskDistance??trade.riskDistance);
          const gross=trade.direction==='BUY'?mark-paperEntry:paperEntry-mark;
          const cost=paperEntry*(Number(trade.costBps||0)/10000);
          trade.paperLastPrice=mark;
          trade.paperUnrealizedR=Number(((gross-cost)/riskUnit).toFixed(3));
          trade.paperLastCheckedAt=new Date().toISOString();
        }
      });
    }
    write('journal',journal);
    renderJournal();
    toast(updated?fa(updated)+' معامله آزمایشی بسته شد':'نتیجه جدیدی برای بستن معامله پیدا نشد');
  }catch(error){
    toast('به‌روزرسانی آزمون کاغذی ناموفق بود: '+error.message);
  }finally{
    button.disabled=false;
    button.textContent='به‌روزرسانی دوباره نتایج آزمایشی';
  }
});
 + amount.toFixed(2);
  if ($('#lotOutput')) {
    if (Number.isFinite(unitValue) && unitValue > 0) {
      const lots = amount / (d * unitValue);
      $('#lotOutput').textContent = 'حجم محاسباتی: ' + lots.toFixed(3) + ' لات · بر اساس ارزش واردشده برای هر 1.0 تغییر قیمت';
    } else {
      $('#lotOutput').textContent = 'برای محاسبه حجم، ارزش هر واحد تغییر قیمت در قرارداد بروکر را وارد کن.';
    }
  }
}

$('#calcRisk')?.addEventListener('click', calc);

['riskBalance', 'riskPercent', 'stopDistance', 'unitValuePerLot'].forEach(id => {
  $('#' + id)?.addEventListener('input', calc);
});

$('#exportCsv')?.addEventListener('click', () => {
  const rows = [
    ['symbol', 'timeframe', 'direction', 'entry_reference', 'paper_entry', 'stop', 'target', 'paper_status', 'paper_exit', 'paper_result_R', 'strategy', 'time', 'reason'],
    ...journal.map(x => [
      x.symbol, x.timeframe, x.direction,
      x.entry, x.paperEntry, x.stop, x.target, x.paperStatus, x.paperExit, x.paperResultR, x.strategy, x.time, x.reason
    ])
  ];

  const csv = '\ufeff' + rows.map(r =>
    r.map(v => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(',')
  ).join('\n');

  const a = document.createElement('a');
  const u = URL.createObjectURL(
    new Blob([csv], { type: 'text/csv;charset=utf-8' })
  );

  a.href = u;
  a.download = 'reza-trader-journal.csv';
  a.click();

  setTimeout(() => URL.revokeObjectURL(u), 1000);
});

$('#clearJournal')?.addEventListener('click', () => {
  if (confirm('تمام سوابق ژورنال این دستگاه پاک شود؟')) {
    journal = [];
    write('journal', journal);
    renderJournal();
    toast('ژورنال پاک شد');
  }
});

$('#saveSettings')?.addEventListener('click', () => {
  write('settings', {
    name: $('#displayName').value,
    symbol: $('#defaultSymbol').value
  });
  toast('تنظیمات ذخیره شد');
});

const settings = read('settings', {});
if (settings.name && $('#displayName')) {
  $('#displayName').value = settings.name;
}
if (settings.symbol && $('#defaultSymbol')) {
  $('#defaultSymbol').value = settings.symbol;
}

if ($('#today')) {
  $('#today').textContent = new Intl.DateTimeFormat('fa-IR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  }).format(new Date());
}

renderWatch();
renderJournal();
calc();

// اتصال امن به سرور
const DEFAULT_API_BASE = 'https://reza-trader-api.onrender.com';
const apiRead = () => {
  const saved = String(read('apiBase', '') ?? '').trim().replace(/\/+$/, '');
  return saved || DEFAULT_API_BASE;
};

async function api(path, opts = {}) {
  const base = apiRead();

  if (!base) {
    throw new Error('ابتدا آدرس API سرور را در تنظیمات وارد کن.');
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(opts.headers || {})
  };

  const res = await fetch(base + path, { ...opts, headers, cache: 'no-store', credentials: 'omit' });
  const data = await res.json().catch(() => ({
    detail: 'پاسخ سرور قابل خواندن نیست'
  }));

  if (!res.ok) {
    throw new Error(data.detail || 'خطای ارتباط با سرور');
  }

  return data;
}

function showAccount(t) {
  const e = $('#accountStatus');
  if (e) e.textContent = t;
}

function setApiStatus(connected, message) {
  const led = $('#apiServerLed');
  const label = $('#apiServerStatus');
  if (led) led.classList.toggle('off', !connected);
  if (label) label.textContent = message;
}

function setProviderStatus(available, message) {
  const label = $('#settingsMarketStatus');
  if (label) label.textContent = message;
  if (label) label.classList.toggle('status-unavailable', !available);
}

function setFeedStatus(available, message) {
  const led = $('#marketFeedLed');
  const label = $('#marketFeedStatus');
  if (led) led.classList.toggle('off', !available);
  if (label) label.textContent = message;
}

const apiBaseInput = $('#apiBase');

if (apiBaseInput) {
  apiBaseInput.value = apiRead();

  apiBaseInput.addEventListener('change', () => {
    write('apiBase', apiBaseInput.value.trim().replace(/\/$/, ''));
    localStorage.removeItem('rtpro_authToken');
    showAccount('آدرس API ذخیره شد. اتصال بازار را بررسی کن.');
  });
}

$('#apiCheck')?.addEventListener('click', async () => {
  if (apiBaseInput) {
    write('apiBase', apiBaseInput.value.trim().replace(/\/$/, ''));
  }

  try {
    const d = await api('/api/health');
    showAccount(
      'سرور متصل است · نسخه ' + d.version +
      ' · سفارش واقعی: غیرفعال'
    );
    setApiStatus(true, 'متصل · نسخه ' + d.version);
    setProviderStatus(d.forex === 'enabled', d.forex === 'enabled' ? 'کلید قیمت فارکس فعال' : 'کلید Twelve Data لازم است');
    toast('اتصال سرور برقرار است');
  } catch (e) {
    showAccount(e.message);
    setApiStatus(false, 'قطع');
    setFeedStatus(false, 'داده در دسترس نیست');
    toast(e.message);
  }
});

// دریافت قیمت‌ها و فهرست پویای بازار
async function refreshQuotes() {
  if (refreshingMarkets) return;
  refreshingMarkets = true;

  const status = $('#feedStatus');
  const list = $('#marketList');

  if (status) status.textContent = 'در حال دریافت اطلاعات بازارها…';

  try {
    // دریافت فهرست رمزارزها و جفت‌ارزها
    const data = await api('/api/markets');
    const markets = Array.isArray(data.markets) ? data.markets : [];

    // Use prices already returned by the market catalog; avoid repeated provider calls.
    const marketMap = new Map(markets.map(x => [x.symbol, x]));
    const aliases = {
      BTCUSD: 'BTCUSDT', ETHUSD: 'ETHUSDT', BNBUSD: 'BNBUSDT',
      SOLUSD: 'SOLUSDT', XRPUSD: 'XRPUSDT', DOGEUSD: 'DOGEUSDT',
      LTCUSD: 'LTCUSDT', TONUSD: 'TONUSDT'
    };

    const watchResults = await Promise.all(
      watch.map(async symbol => {
        const marketSymbol = aliases[symbol] || symbol;
        const item = marketMap.get(marketSymbol);

        if (item && item.price != null && Number(item.price) > 0) {
          return {
            symbol, price: Number(item.price), source: item.source || 'API',
            change: item.change_pct, age: item.age_seconds, error: null
          };
        }

        if (!item) {
          try {
            const q = await api('/api/market/quote/' + encodeURIComponent(symbol));
            return {
              symbol, price: Number(q.price), source: q.source || 'API',
              change: q.change_pct, age: q.age_seconds, error: null
            };
          } catch (e) {
            return { symbol, price: null, source: '', change: null, age: null, error: e.message };
          }
        }

        return {
          symbol, price: null, source: item.source || '',
          change: item.change_pct, age: item.age_seconds,
          error: item.status === 'queued' ? 'در صف دریافت قیمت' :
            (item.error || 'قیمت هنوز دریافت نشده است')
        };
      })
    );


    // نمایش واچ‌لیست
    if ($('#watchlist')) {
      $('#watchlist').innerHTML = watchResults.map(x => `
        <div class="asset">
          <div class="asset-head">
            <b>${escapeHtml(x.symbol)}</b>
            <i class="symbol-dot"></i>
          </div>
          <span>${escapeHtml(x.error || x.source)}</span>
          <strong>${
            x.price == null || !Number.isFinite(x.price)
              ? '--'
              : x.price.toLocaleString('en-US', {
                  maximumFractionDigits: 8
                })
          }</strong>
        </div>
      `).join('');
    }

    // رمزارزهای نوبیتکس
    const crypto = markets
      .filter(x =>
        x.quote_currency === 'USDT' &&
        x.price != null &&
        Number(x.price) > 0
      )
      .sort((a, b) => String(a.symbol).localeCompare(String(b.symbol)));

    const cryptoRows = crypto.map(x => `
      <div class="market-row">
        <div>
          <b>${escapeHtml(x.base || x.symbol)}</b>
          <small>
            ${escapeHtml(x.symbol)} · نوبیتکس ·
            تغییر روزانه:
            ${
              x.change_pct == null
                ? '--'
                : Number(x.change_pct).toFixed(2) + '%'
            }
          </small>
        </div>
        <strong>
          ${Number(x.price).toLocaleString('en-US', {
            maximumFractionDigits: 8
          })}
        </strong>
      </div>
    `).join('');

    // فارکس و طلا
    const forex = markets.filter(x => x.source === 'Twelve Data');
    const providerErrors = data.provider_errors || {};

    const forexRows = forex.map(x => {
      const price = x.price != null && Number(x.price) > 0
        ? Number(x.price).toLocaleString('en-US', { maximumFractionDigits: 6 })
        : '--';

      let detail = x.status === 'available' || x.status === 'stale'
        ? 'Twelve Data'
        : x.status === 'queued'
          ? 'در صف دریافت قیمت'
          : 'برای قیمت زنده نیاز به کلید Twelve Data';

      if (x.age_seconds != null) {
        detail += ' · به‌روزرسانی ' +
          (x.age_seconds < 60 ? 'کمتر از یک دقیقه قبل' :
            fa(Math.floor(x.age_seconds / 60)) + ' دقیقه قبل');
      }
      if (x.error && x.price == null) detail = x.error;

      return `
        <div class="market-row">
          <div>
            <b>${escapeHtml(x.symbol)}</b>
            <small>${escapeHtml(detail)}</small>
          </div>
          <strong>${price}</strong>
        </div>
      `;
    }).join('');

    if (list) {
      const providerNotice = Object.entries(providerErrors).map(([provider, message]) =>
        '<div class="info-card"><b>اختلال منبع ' + escapeHtml(provider) + '</b><p>' + escapeHtml(message) + '</p></div>'
      ).join('');

      list.innerHTML = providerNotice + `
        <div class="section-label">
          رمزارزها · قیمت مرجع USDT · ${fa(crypto.length)} بازار
        </div>
        ${
          cryptoRows ||
          '<div class="empty-state">قیمت رمزارزها در دسترس نیست.</div>'
        }

        <div class="section-label">
          فارکس و طلا · ${fa(forex.length)} نماد
        </div>
        ${
          forexRows ||
          '<div class="empty-state">فهرست فارکس در دسترس نیست.</div>'
        }
      `;
    }

    setApiStatus(true, 'متصل');
    const hasFreshForex = forex.some(item =>
      item.price != null && Number(item.price) > 0 &&
      item.status === 'available' &&
      (item.age_seconds == null || item.age_seconds <= 900)
    );
    const hasLiveQuotes = crypto.some(item => item.price != null && Number(item.price) > 0) || hasFreshForex;
    setProviderStatus(hasFreshForex, hasFreshForex ? 'قیمت فارکس دریافت شد' : 'قیمت تازه فارکس در دسترس نیست');
    setFeedStatus(hasLiveQuotes, hasLiveQuotes ? 'داده معتبر دریافت شد' : 'قیمت تازه در دسترس نیست');
    if (status) {
      status.textContent =
        'آخرین به‌روزرسانی: ' +
        new Date().toLocaleTimeString('fa-IR') +
        ' · رمزارز: ' + fa(crypto.length) +
        ' · فارکس: ' + fa(forex.length);
    }

  } catch (e) {
    setApiStatus(false, 'قطع');
    setFeedStatus(false, 'قطع');
    if (status) status.textContent = 'خطا: ' + e.message;

    if (list) {
      list.innerHTML = `
        <div class="empty-state">
          دریافت بازار ناموفق بود: ${escapeHtml(e.message)}
        </div>
      `;
    }

    toast('دریافت اطلاعات بازار ناموفق بود');
  } finally {
    refreshingMarkets = false;
  }
}

$('#refreshQuotes')?.addEventListener('click', refreshQuotes);

// دریافت خودکار قیمت‌ها در شروع، بازگشت به اپ و هنگام فعال بودن صفحه
let marketRefreshTimer = null;
let marketRefreshKick = null;

function startMarketRefresh() {
  if (marketRefreshTimer) clearInterval(marketRefreshTimer);
  if (marketRefreshKick) clearTimeout(marketRefreshKick);

  // دریافت فوری در شروع؛ حتی اگر تنظیمات محلی قبلی خالی یا خراب باشد.
  if (navigator.onLine) refreshQuotes();

  // تازه‌سازی دوره‌ای در زمان فعال بودن اپ
  marketRefreshTimer = setInterval(() => {
    if (!document.hidden && navigator.onLine) refreshQuotes();
  }, 60000);
}

if (apiBaseInput) {
  apiBaseInput.addEventListener('change', () => {
    write('apiBase', apiBaseInput.value.trim().replace(/\/$/, ''));
    startMarketRefresh();
  });
}

window.addEventListener('online', startMarketRefresh);
window.addEventListener('focus', () => {
  if (!document.hidden && navigator.onLine) refreshQuotes();
});
window.addEventListener('pageshow', () => {
  if (navigator.onLine) startMarketRefresh();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && navigator.onLine) refreshQuotes();
});

// اجرای قطعی اولین دریافت پس از بارگذاری اسکریپت
startMarketRefresh();

// تحلیل تکنیکال
function renderCandles(candles) {
  const box = $('#priceChart');
  if (!box || !candles.length) return;
  const width = 900, height = 300, pad = 18;
  const values = candles.flatMap(c => [c.high, c.low]);
  const max = Math.max(...values), min = Math.min(...values);
  const range = max - min || 1;
  const y = v => pad + (max - v) / range * (height - 2 * pad);
  const slot = (width - 2 * pad) / candles.length;
  const bodyW = Math.max(2, Math.min(9, slot * .58));
  const shapes = candles.map((c, i) => {
    const x = pad + i * slot + slot / 2;
    const up = c.close >= c.open;
    const top = y(Math.max(c.open, c.close));
    const bottom = y(Math.min(c.open, c.close));
    const color = up ? '#42d8b1' : '#ff7183';
    return '<line x1="' + x + '" y1="' + y(c.high) + '" x2="' + x + '" y2="' + y(c.low) + '" stroke="' + color + '" stroke-width="1.3"/><rect x="' + (x-bodyW/2) + '" y="' + top + '" width="' + bodyW + '" height="' + Math.max(1.5,bottom-top) + '" rx="1" fill="' + color + '"/>';
  }).join('');
  const grid = [0,1,2,3].map(i => { const gy = pad + i*(height-2*pad)/3; return '<line x1="' + pad + '" y1="' + gy + '" x2="' + (width-pad) + '" y2="' + gy + '" stroke="#26364c" stroke-dasharray="4 5"/>'; }).join('');
  box.innerHTML = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="نمودار کندلی">' + grid + shapes + '</svg>';
}

async function loadChart(symbol, interval) {
  const status = $('#chartStatus');
  if (status) status.textContent = 'در حال دریافت کندل‌ها…';
  const d = await api('/api/candles?symbol=' + encodeURIComponent(symbol) + '&interval=' + encodeURIComponent(interval) + '&outputsize=100');
  renderCandles(d.candles || []);
  if (status) status.textContent = fa((d.candles || []).length) + ' کندل · ' + symbol + ' · ' + interval;
}

$('#runAnalysis')?.addEventListener('click', async () => {
  const box = $('#analysisResult');
  if (!box) return;
  box.textContent = 'در حال دریافت کندل و تحلیل…';
  const s = $('#autoSymbol').value, iv = $('#autoInterval').value;
  try {
    const results = await Promise.all([api('/api/analysis/' + encodeURIComponent(s) + '?interval=' + encodeURIComponent(iv)), loadChart(s, iv)]);
    const d = results[0];
    const direction = d.direction === 'BUY' ? 'خرید' : d.direction === 'SELL' ? 'فروش' : 'انتظار';
    const price = v => v == null ? '—' : Number(v).toLocaleString('en-US', {maximumFractionDigits:6});
    box.innerHTML = '<b>' + escapeHtml(s) + ' · ' + direction + ' · امتیاز ' + fa(d.score) + '/100</b>' +
      '<p>قیمت: ' + price(d.last_price) + ' · RSI: ' + price(d.rsi14) + '</p>' +
      '<p>EMA20: ' + price(d.ema20) + ' · EMA50: ' + price(d.ema50) + ' · ATR: ' + price(d.atr14) + '</p>' +
      (d.direction === 'WAIT' ? '<p>شرایط ورود کامل نیست؛ فعلاً معامله‌ای پیشنهاد نمی‌شود.</p>' : '<p>ورود: ' + price(d.entry) + ' · حد ضرر: ' + price(d.stop_loss) + ' · حد سود: ' + price(d.take_profit) + ' · نسبت سود به زیان: 1:' + price(d.risk_reward) + '</p>') +
      '<small>' + escapeHtml(d.reason) + '<br>' + escapeHtml(d.warning) + '</small>' +
      '<div class="form-actions"><button type="button" class="primary-btn compact" id="saveAutoAnalysis">ذخیره این تحلیل در ژورنال</button></div>';

    $('#saveAutoAnalysis')?.addEventListener('click', () => {
      const item = {
        localId: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8),
        symbol: s,
        timeframe: iv,
        direction: d.direction,
        entry: d.entry == null ? '' : String(d.entry),
        stop: d.stop_loss == null ? '' : String(d.stop_loss),
        target: d.take_profit == null ? '' : String(d.take_profit),
        reason: 'تحلیل خودکار: ' + d.reason + ' | امتیاز: ' + d.score + '/100',
        time: new Date().toLocaleString('fa-IR')
      };
      journal.unshift(item);
      write('journal', journal);
      renderJournal();
      toast('تحلیل خودکار در ژورنال همین دستگاه ذخیره شد');
    });
  } catch(e) { box.textContent = e.message; if ($('#chartStatus')) $('#chartStatus').textContent = 'دریافت نمودار/تحلیل ناموفق بود.'; }
});
// ژورنال در این نسخه به‌صورت محلی روی دستگاه نگهداری می‌شود.


// اسکن چندنمادی کنترل‌شده؛ بدون سفارش‌گذاری و بدون اجرای خودکار
let scannerResults = [];
let scannerBusy = false;
const scannerSupported = new Set([
  'XAUUSD','EURUSD','GBPUSD','USDJPY','AUDUSD','USDCAD','USDCHF','NZDUSD',
  'EURGBP','EURJPY','EURCHF','EURAUD','EURCAD','EURNZD','GBPJPY','GBPCHF',
  'GBPAUD','GBPCAD','GBPNZD','AUDJPY','AUDCAD','AUDCHF','AUDNZD',
  'CADJPY','CHFJPY','NZDJPY','NZDCAD','NZDCHF',
  'BTCUSD','ETHUSD','BNBUSD','SOLUSD','XRPUSD','DOGEUSD','LTCUSD','TONUSD'
]);
const scannerDelay = ms => new Promise(resolve => setTimeout(resolve, ms));
const priceText = value => value == null ? '—' : Number(value).toLocaleString('en-US',{maximumFractionDigits:8});
function renderScannerResults(){
  const target=$('#scannerResults');
  if(!target)return;
  if(!scannerResults.length){
    target.innerHTML='<div class="empty-state">نتیجه‌ای برای نمایش وجود ندارد.</div>';
    return;
  }
  const familyName=name=>({
    trend_pullback:'ادامه روند و پولبک',
    donchian_breakout:'شکست کانال دونچیان',
    rsi_bollinger_reversion:'بازگشت به میانگین RSI/بولینگر'
  }[name]||name||'—');
  target.innerHTML=scannerResults.map(r=>{
    const label=r.direction==='BUY'?'خرید':r.direction==='SELL'?'فروش':r.error?'خطا':'انتظار';
    const cls=r.direction==='BUY'?'buy':r.direction==='SELL'?'sell':'wait';
    const wf=r.walk_forward||{};
    return '<article class="scanner-result"><div class="scanner-result-head"><b>'+escapeHtml(r.symbol)+'</b><span class="direction '+cls+'">'+label+'</span></div>'+
      (r.error?'<p>'+escapeHtml(r.error)+'</p>':
      '<div class="scanner-stats"><span>استراتژی <b>'+escapeHtml(familyName(r.symbol_strategy))+'</b></span><span>وین‌ریت آزمون <b>'+fa(wf.test_win_rate||0)+'٪</b></span><span>PF <b>'+fa(wf.test_profit_factor||0)+'</b></span><span>تعداد آزمون <b>'+fa(wf.test_trades||0)+'</b></span><span>خالص R <b>'+fa(wf.test_net_r||0)+'</b></span></div>'+
      '<p>'+escapeHtml(r.reason||'')+'</p>'+
      (r.direction==='WAIT'?'<small>فیلترهای کیفیت یا شرط ورود برقرار نیست؛ سیگنال صادر نشد.</small>':'<div class="scanner-levels"><span>ورود مرجع <b>'+priceText(r.entry_reference)+'</b></span><span>حد ضرر <b>'+priceText(r.stop_loss)+'</b></span><span>حد سود <b>'+priceText(r.take_profit)+'</b></span></div>'))+
      '</article>';
  }).join('');
  const save=$('#saveScannerSignals');
  if(save)save.disabled=!scannerResults.some(r=>!r.error&&(r.direction==='BUY'||r.direction==='SELL'));
}
$('#runScanner')?.addEventListener('click',async()=>{
  if(scannerBusy)return;
  const progress=$('#scannerProgress');
  const button=$('#runScanner');
  const interval=$('#scannerInterval')?.value||'15min';
  const symbols=[...new Set(watch)].filter(s=>scannerSupported.has(s)).slice(0,4);
  if(!symbols.length){
    toast('واچ‌لیست نماد پشتیبانی‌شده‌ای برای تحلیل ندارد');
    return;
  }
  scannerBusy=true;
  button.disabled=true;
  button.textContent='اسکن در حال اجرا…';
  scannerResults=[];
  renderScannerResults();
  for(let i=0;i<symbols.length;i++){
    const symbol=symbols[i];
    if(progress)progress.textContent='در حال تحلیل '+symbol+' · '+fa(i+1)+' از '+fa(symbols.length)+' · لطفاً صفحه را باز نگه دار.';
    try{
      const data=await api('/api/ai/signal/'+encodeURIComponent(symbol)+'?interval='+encodeURIComponent(interval)+'&cost_bps=4');
      scannerResults.push({...data,symbol,interval,error:null});
    }catch(error){
      scannerResults.push({symbol,interval,error:error.message});
    }
    renderScannerResults();
    if(i<symbols.length-1) await scannerDelay(8000);
  }
  const actionable=scannerResults.filter(r=>!r.error&&(r.direction==='BUY'||r.direction==='SELL')).length;
  if(progress)progress.textContent='اسکن تمام شد · '+fa(scannerResults.length)+' نماد بررسی شد · '+fa(actionable)+' نتیجه خرید/فروش · '+new Date().toLocaleTimeString('fa-IR');
  scannerBusy=false;
  button.disabled=false;
  button.textContent='اسکن دوباره';
});
$('#saveScannerSignals')?.addEventListener('click',()=>{
  const actionable=scannerResults.filter(r=>!r.error&&(r.direction==='BUY'||r.direction==='SELL'));
  if(!actionable.length){toast('سیگنال خرید یا فروش معتبری برای ذخیره نیست');return;}
  const existing=new Set(journal.map(x=>x.scannerKey).filter(Boolean));
  let added=0;
  actionable.forEach(r=>{
    const key=[r.symbol,r.interval,r.direction,String(r.entry_reference)].join('|');
    if(existing.has(key))return;
    journal.unshift({
      localId:String(Date.now())+'-'+Math.random().toString(36).slice(2,8),
      scannerKey:key,
      symbol:r.symbol,
      timeframe:r.interval,
      direction:r.direction,
      entry:r.entry_reference==null?'':String(r.entry_reference),
      stop:r.stop_loss==null?'':String(r.stop_loss),
      target:r.take_profit==null?'':String(r.take_profit),
      reason:'اسکن چنداستراتژی · '+(r.symbol_strategy||'')+' · وین‌ریت آزمون '+(r.walk_forward?.test_win_rate??'—')+'٪ · PF '+(r.walk_forward?.test_profit_factor??'—')+' · '+(r.reason||''),
      time:new Date().toLocaleString('fa-IR'),
      signalTime:r.signal_time,
      riskDistance:r.risk_distance,
      costBps:4,
      strategy:r.symbol_strategy,
      paperStatus:'OPEN',
      paperResultR:null
    });
    added++;
  });
  write('journal',journal);
  renderJournal();
  toast(added?fa(added)+' تحلیل به ژورنال اضافه شد':'این نتایج قبلاً ذخیره شده‌اند');
});


// Multi-strategy walk-forward research; no live orders.
$('#runAiBacktest')?.addEventListener('click',async()=>{
  const button=$('#runAiBacktest');
  const status=$('#aiStatus');
  const output=$('#aiResults');
  if(button.disabled)return;
  button.disabled=true;
  button.textContent='در حال اجرای Walk-forward…';
  if(status)status.textContent='سه خانواده استراتژی روی بخش‌های زمانی جداگانه ارزیابی می‌شوند. لطفاً صفحه را باز نگه دار.';
  if(output)output.innerHTML='';
  try{
    const symbol=$('#aiSymbol')?.value||'XAUUSD';
    const interval=$('#aiInterval')?.value||'15min';
    const cost=Math.max(0,Math.min(200,Number($('#aiCostBps')?.value||4)));
    const result=await api('/api/ai/walk-forward/'+encodeURIComponent(symbol)+'?interval='+encodeURIComponent(interval)+'&cost_bps='+encodeURIComponent(cost));
    if(status)status.textContent='آزمون تمام شد · '+fa(result.candles)+' کندل · '+fa(result.folds)+' بازه مستقل · '+fa(result.test_trades)+' معامله خارج از نمونه';
    if(output){
      const strategyName=name=>({
        trend_pullback:'ادامه روند و پولبک',
        donchian_breakout:'شکست کانال دونچیان',
        rsi_bollinger_reversion:'بازگشت به میانگین RSI و باند بولینگر'
      }[name]||name);
      const rows=(result.fold_results||[]).map((fold,i)=>{
        const m=fold.test_metrics||{};
        return '<tr><td>'+fa(i+1)+'</td><td>'+escapeHtml(strategyName(fold.selected_strategy))+'</td><td>'+fa(m.trades||0)+'</td><td>'+fa(m.win_rate||0)+'٪</td><td>'+fa(m.net_r||0)+'</td><td>'+fa(m.profit_factor||0)+'</td></tr>';
      }).join('');
      output.innerHTML='<div class="ai-metrics">'+
       '<div><small>وین‌ریت کل آزمون</small><b>'+fa(result.test_win_rate||0)+'٪</b></div>'+
       '<div><small>تعداد معاملات آزمون</small><b>'+fa(result.test_trades||0)+'</b></div>'+
       '<div><small>فاکتور سود کل</small><b>'+fa(result.test_profit_factor||0)+'</b></div>'+
       '<div><small>سود خالص کل (R)</small><b>'+fa(result.test_net_r||0)+'</b></div>'+
       '<div><small>بیشترین افت یک بازه (R)</small><b>'+fa(result.max_fold_drawdown_r||0)+'</b></div>'+
       '<div><small>هزینه فرضی رفت‌وبرگشت</small><b>'+fa(result.cost_bps_round_trip||0)+' bps</b></div></div>'+
       '<div class="ai-parameters">روش آزمون: انتخاب استراتژی فقط با داده‌های گذشته، سپس ارزیابی روی بازه بعدی که در انتخاب استفاده نشده است.</div>'+
       '<div class="ai-table-wrap"><table class="ai-table"><thead><tr><th>بازه</th><th>استراتژی منتخب</th><th>تعداد</th><th>وین‌ریت</th><th>خالص R</th><th>PF</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
       '<div class="ai-verdict">'+(result.paper_test_eligible?'حداقل شروط آماری اولیه برای ورود به آزمون کاغذی را پاس کرده است؛ هنوز مجوز معامله نیست.':'حداقل شروط اولیه آزمون کاغذی را پاس نکرده است؛ فعلاً رد می‌شود.')+'</div>'+
       '<p class="scanner-note">'+escapeHtml(result.warning||'')+'</p>';
    }
  }catch(error){
    if(status)status.textContent='ارزیابی انجام نشد: '+error.message;
  }finally{
    button.disabled=false;
    button.textContent='اجرای دوباره Walk-forward';
  }
});


$('#updatePaperTrades')?.addEventListener('click',async()=>{
  const button=$('#updatePaperTrades');
  if(button.disabled)return;
  const openTrades=journal.filter(x=>x.paperStatus==='OPEN'&&x.signalTime&&x.entry&&x.stop&&x.target&&x.riskDistance);
  if(!openTrades.length){toast('معامله آزمایشی بازی برای بررسی وجود ندارد');return;}
  button.disabled=true;
  button.textContent='در حال بررسی نتایج…';
  let updated=0;
  try{
    const groups=new Map();
    openTrades.forEach(trade=>{
      const key=trade.symbol+'|'+trade.timeframe;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(trade);
    });
    for(const [key,trades] of groups){
      const [symbol,interval]=key.split('|');
      const data=await api('/api/candles?symbol='+encodeURIComponent(symbol)+'&interval='+encodeURIComponent(interval)+'&outputsize=5000');
      const candles=data.candles||[];
      trades.forEach(trade=>{
        if(candles.length && String(trade.signalTime)<String(candles[0].datetime)){
          trade.paperStatus='HISTORY_GAP';
          trade.paperLastCheckedAt=new Date().toISOString();
          return;
        }
        const future=candles.filter(c=>String(c.datetime)>String(trade.signalTime));
        let closed=false,barsProcessed=0;
        for(const bar of future){
          barsProcessed++;
          if(trade.paperEntry==null){
            const nextOpen=Number(bar.open), plannedStop=Number(trade.stop), plannedTarget=Number(trade.target);
            const invalidGap=trade.direction==='BUY'?(nextOpen<=plannedStop||nextOpen>=plannedTarget):(nextOpen>=plannedStop||nextOpen<=plannedTarget);
            if(invalidGap){trade.paperStatus='SKIPPED_GAP';trade.paperExitTime=bar.datetime;closed=true;break;}
            trade.paperEntry=nextOpen;
            trade.paperRiskDistance=Math.abs(trade.paperEntry-Number(trade.stop));
            if(!Number.isFinite(trade.paperRiskDistance)||trade.paperRiskDistance<=0){trade.paperStatus='HISTORY_GAP';closed=true;break;}
          }
          const entry=Number(trade.paperEntry),stop=Number(trade.stop),target=Number(trade.target);
          let exit=null,status=null;
          if(trade.direction==='BUY'){
            if(bar.open<=stop){exit=Number(bar.open);status='LOSS';}
            else if(bar.open>=target){exit=target;status='WIN';}
            else if(bar.low<=stop){exit=stop;status='LOSS';}
            else if(bar.high>=target){exit=target;status='WIN';}
          }else if(trade.direction==='SELL'){
            if(bar.open>=stop){exit=Number(bar.open);status='LOSS';}
            else if(bar.open<=target){exit=target;status='WIN';}
            else if(bar.high>=stop){exit=stop;status='LOSS';}
            else if(bar.low<=target){exit=target;status='WIN';}
          }
          if(status){
            const gross=trade.direction==='BUY'?exit-entry:entry-exit;
            trade.paperStatus=status;
            trade.paperExit=exit;
            trade.paperExitTime=bar.datetime;
            const cost=entry*(Number(trade.costBps||0)/10000);
            trade.paperResultR=Number(((gross-cost)/Number(trade.paperRiskDistance)).toFixed(3));
            trade.paperExitReason='STOP_OR_TARGET';
            closed=true;updated++;break;
          }
          if(barsProcessed>=24){
            const exit=Number(bar.close);
            const gross=trade.direction==='BUY'?exit-Number(trade.paperEntry):Number(trade.paperEntry)-exit;
            const cost=Number(trade.paperEntry)*(Number(trade.costBps||0)/10000);
            trade.paperResultR=Number(((gross-cost)/Number(trade.paperRiskDistance)).toFixed(3));
            trade.paperStatus=trade.paperResultR>0?'WIN':'LOSS';
            trade.paperExit=exit;
            trade.paperExitTime=bar.datetime;
            trade.paperExitReason='TIME';
            closed=true;updated++;break;
          }
        }
        if(!closed&&future.length){
          const last=future[future.length-1];
          const mark=Number(last.close);
          const paperEntry=Number(trade.paperEntry??trade.entry);
          const riskUnit=Number(trade.paperRiskDistance??trade.riskDistance);
          const gross=trade.direction==='BUY'?mark-paperEntry:paperEntry-mark;
          const cost=paperEntry*(Number(trade.costBps||0)/10000);
          trade.paperLastPrice=mark;
          trade.paperUnrealizedR=Number(((gross-cost)/riskUnit).toFixed(3));
          trade.paperLastCheckedAt=new Date().toISOString();
        }
      });
    }
    write('journal',journal);
    renderJournal();
    toast(updated?fa(updated)+' معامله آزمایشی بسته شد':'نتیجه جدیدی برای بستن معامله پیدا نشد');
  }catch(error){
    toast('به‌روزرسانی آزمون کاغذی ناموفق بود: '+error.message);
  }finally{
    button.disabled=false;
    button.textContent='به‌روزرسانی دوباره نتایج آزمایشی';
  }
});
