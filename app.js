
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
            ${x.entry ? ' · ورود: ' + escapeHtml(x.entry) : ''}
            ${x.stop ? ' · SL: ' + escapeHtml(x.stop) : ''}
            ${x.target ? ' · TP: ' + escapeHtml(x.target) : ''}
            <br>${escapeHtml(x.reason || 'بدون توضیح')}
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
  const item = {
    localId: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8),
    symbol: $('#sigSymbol').value,
    timeframe: $('#sigTimeframe').value,
    direction: $('#sigDirection').value,
    entry: $('#sigEntry').value.trim(),
    stop: $('#sigStop').value.trim(),
    target: $('#sigTarget').value.trim(),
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
  const b = Number($('#riskBalance').value);
  const p = Number($('#riskPercent').value);
  const d = Number($('#stopDistance').value);

  if (b <= 0 || p <= 0 || p > 2 || d <= 0) {
    $('#riskAmount').textContent = '--';
    return;
  }

  $('#riskAmount').textContent = '$' + (b * p / 100).toFixed(2);
}

$('#calcRisk')?.addEventListener('click', calc);

['riskBalance', 'riskPercent', 'stopDistance'].forEach(id => {
  $('#' + id)?.addEventListener('input', calc);
});

$('#exportCsv')?.addEventListener('click', () => {
  const rows = [
    ['symbol', 'timeframe', 'direction', 'entry', 'stop', 'target', 'time', 'reason'],
    ...journal.map(x => [
      x.symbol, x.timeframe, x.direction,
      x.entry, x.stop, x.target, x.time, x.reason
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

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// اتصال امن به سرور
const DEFAULT_API_BASE = 'https://reza-trader-api.onrender.com';
const apiRead = () => {
  const saved = String(read('apiBase', '') ?? '').trim().replace(/\/+$/, '');
  return saved || DEFAULT_API_BASE;
};
const authToken = () => read('authToken', '');

async function api(path, opts = {}) {
  const base = apiRead();

  if (!base) {
    throw new Error('ابتدا آدرس API سرور را در تنظیمات وارد کن.');
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(opts.headers || {})
  };

  if (authToken()) {
    headers.Authorization = 'Bearer ' + authToken();
  }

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

const apiBaseInput = $('#apiBase');

if (apiBaseInput) {
  apiBaseInput.value = apiRead();

  apiBaseInput.addEventListener('change', () => {
    write('apiBase', apiBaseInput.value.trim().replace(/\/$/, ''));
    write('authToken', '');
    showAccount('آدرس ذخیره شد؛ برای استفاده از حساب دوباره وارد شو.');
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
    toast('اتصال سرور برقرار است');
  } catch (e) {
    showAccount(e.message);
    toast(e.message);
  }
});

async function syncJournal() {
  for (const x of journal.filter(v => !v.cloudId)) {
    const saved = await api('/api/journal', {
      method: 'POST',
      body: JSON.stringify({
        symbol: x.symbol,
        timeframe: x.timeframe || 'M15',
        direction: x.direction,
        entry: x.entry ? Number(x.entry) : null,
        stop: x.stop ? Number(x.stop) : null,
        target: x.target ? Number(x.target) : null,
        note: x.reason || ''
      })
    });

    x.cloudId = saved.id;
  }

  write('journal', journal);

  const remote = await api('/api/journal');
  const known = new Set(
    journal.map(x => x.cloudId).filter(Boolean)
  );

  for (const x of remote) {
    if (!known.has(x.id)) {
      journal.push({
        cloudId: x.id,
        symbol: x.symbol,
        timeframe: x.timeframe,
        direction: x.direction,
        entry: x.entry ?? '',
        stop: x.stop ?? '',
        target: x.target ?? '',
        reason: x.note || '',
        time: new Date(x.created_at).toLocaleString('fa-IR')
      });
    }
  }

  journal.sort((a, b) => String(b.time).localeCompare(String(a.time)));
  write('journal', journal);
  renderJournal();
}

async function authAction(path) {
  try {
    const d = await api(path, {
      method: 'POST',
      body: JSON.stringify({
        email: $('#authEmail').value.trim(),
        password: $('#authPassword').value
      })
    });

    write('authToken', d.access_token);
    await syncJournal();

    showAccount('ورود موفق: ' + d.user.email + ' · ژورنال همگام شد');
    toast('حساب متصل شد');
  } catch (e) {
    showAccount(e.message);
    toast(e.message);
  }
}

$('#registerBtn')?.addEventListener('click', () =>
  authAction('/api/auth/register')
);

$('#loginBtn')?.addEventListener('click', () =>
  authAction('/api/auth/login')
);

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

    const quoteMap = new Map(watchResults.map(x => [x.symbol, x]));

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
      list.innerHTML = `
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

    if (status) {
      status.textContent =
        'آخرین به‌روزرسانی: ' +
        new Date().toLocaleTimeString('fa-IR') +
        ' · رمزارز: ' + fa(crypto.length) +
        ' · فارکس: ' + fa(forex.length);
    }

  } catch (e) {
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
      '<small>' + escapeHtml(d.reason) + '<br>' + escapeHtml(d.warning) + '</small>';
  } catch(e) { box.textContent = e.message; if ($('#chartStatus')) $('#chartStatus').textContent = 'دریافت نمودار/تحلیل ناموفق بود.'; }
});
// همگام‌سازی ژورنال بعد از ثبت تحلیل
$('#saveSignal')?.addEventListener('click', async () => {
  if (!authToken() || !journal.length) return;

  try {
    await syncJournal();
    toast('ژورنال با حساب ابری همگام شد');
  } catch (e) {
    toast('ذخیره محلی انجام شد؛ همگام‌سازی ابری ناموفق بود');
  }
});

// زمان‌بند خودکار واحد در بخش بالاتر مدیریت می‌شود.\n