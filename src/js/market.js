/* ============================================================
   MARKET WATCH
   - Three exchange cards: price, 24 h change, 24 h volume (BTC). Click to chart.
   - Candlestick chart for one exchange at a time: candles above, that exchange's
     volume below, each with its own axis (never a dual axis). Up = hollow green,
     down = solid red, so direction never rests on colour alone. Hover shows OHLC.
   - VIX, Fear & Greed, and where the price sits in its 24 h range.
   One failing source only affects its own card.
   ============================================================ */
window.PageMarket = (function () {
  const EXCHANGES = ['binance', 'coinbase', 'bitfinex'];
  const NAMES = { binance: 'BINANCE', coinbase: 'COINBASE', bitfinex: 'BITFINEX' };
  const PAIRS = { binance: 'BTC-USDT', coinbase: 'BTC-USD', bitfinex: 'BTC-USD' };
  // validated with a CVD/contrast check on both dark surfaces
  const COLORS = { binance: '#E07800', coinbase: '#3D8EEB', bitfinex: '#1FB57A' };
  // range → [candle seconds, count, refresh seconds]; seconds all three exchanges support
  const RANGES = { '24h': [900, 96, 60], '7d': [3600, 168, 300], '30d': [21600, 120, 900], '1y': [86400, 365, 3600] };
  const IV_LABEL = { 900: '15M', 3600: '1H', 21600: '6H', 86400: '1D' };
  const TICKER_MS = 15000, VIX_MS = 300000, FNG_MS = 3600000;

  let range = '7d';
  let chartEx = 'binance';
  const tickers = {};                 // ex → {price, change_pct, volume_btc, high, low, online, ts}
  const cache = {};                   // `${ex}:${range}` → {rows, ts, error}
  let vix = null, fng = null;
  let hoverIdx = null;
  const listeners = [];               // tickers subscribers (the ON-CHAIN page, the notch)

  const $ = (id) => document.getElementById(id);
  const css = (name) => getComputedStyle(document.body).getPropertyValue(name).trim();

  // ---------------- formatting ----------------
  const fmtUsd = (v) => (v ? '$' + Math.round(v).toLocaleString('en-US') : '—');
  function fmtPct(v) {
    if (v === null || v === undefined || isNaN(v)) return '—';
    const arrow = v > 0 ? '▲' : v < 0 ? '▼' : '■';
    return `${arrow} ${Math.abs(v).toFixed(2)}%`;
  }
  function fmtVol(v) {
    if (!v) return '—';
    return v >= 1000 ? (v / 1000).toFixed(1) + 'K BTC' : (v >= 10 ? Math.round(v) : v.toFixed(2)) + ' BTC';
  }
  const dirClass = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

  // ---------------- tickers ----------------
  async function pollTickers() {
    await Promise.all(EXCHANGES.map(async (ex) => {
      try {
        tickers[ex] = { ...(await API.tickers[ex]()), online: true, ts: Date.now() };
      } catch (e) {
        console.warn('[ticker]', ex, e.message);
        tickers[ex] = { ...(tickers[ex] || {}), online: false };
      }
      // show each exchange as soon as it answers; a slow one must not hold up the rest
      renderTickers();
      renderRange();
      listeners.forEach((fn) => fn(tickers));
    }));
  }

  function renderTickers() {
    EXCHANGES.forEach((ex) => {
      const card = $('mk-' + ex);
      const raw = tickers[ex];
      card.classList.toggle('offline', !raw || !raw.online);
      const d = raw && raw.ts ? raw : null;      // never succeeded → dashes
      card.querySelector('.px').textContent = d ? fmtUsd(d.price) : '—';
      const chg = card.querySelector('.chg');
      chg.textContent = d ? fmtPct(d.change_pct) : '—';
      chg.className = 'chg ' + (d ? dirClass(d.change_pct) : '');
      card.querySelector('.vol').textContent = d ? 'VOL ' + fmtVol(d.volume_btc) : '';
    });
  }

  function renderRange() {
    const d = tickers[chartEx];
    const box = $('mk-range');
    $('mk-range-ex').textContent = NAMES[chartEx];
    const ok = d && d.ts && d.high > d.low;
    box.classList.toggle('offline', !ok || !d.online);
    const needle = $('mk-range-needle');
    if (!ok) {
      $('mk-range-lo').textContent = '—';
      $('mk-range-hi').textContent = '—';
      needle.style.display = 'none';
      return;
    }
    const pos = Math.max(0, Math.min(1, (d.price - d.low) / (d.high - d.low)));
    needle.style.left = `calc(${(pos * 100).toFixed(1)}% - 3px)`;
    needle.style.display = 'block';
    $('mk-range-lo').textContent = fmtUsd(d.low);
    $('mk-range-hi').textContent = fmtUsd(d.high);
  }

  // ---------------- VIX / Fear & Greed ----------------
  async function pollVix() {
    try { vix = { ...(await API.vix()), online: true }; }
    catch (e) { console.warn('[vix]', e.message); vix = { ...(vix || {}), online: false }; }
    renderVix();
  }
  async function pollFng() {
    try { fng = { ...(await API.fearGreed()), online: true }; }
    catch (e) { console.warn('[fng]', e.message); fng = { ...(fng || {}), online: false }; }
    renderFng();
  }

  function renderVix() {
    $('mk-vix').classList.toggle('offline', !vix || !vix.online);
    $('mk-vix-v').textContent = vix && vix.value ? vix.value.toFixed(2) : '—';
    const c = $('mk-vix-chg');
    c.textContent = vix ? fmtPct(vix.change_pct) : '—';
    c.className = 'chg ' + (vix ? dirClass(vix.change_pct) : '');
    drawSpark($('mk-vix-spark'), vix && vix.history ? vix.history.slice(-60) : []);
  }
  function renderFng() {
    $('mk-fng').classList.toggle('offline', !fng || !fng.online);
    $('mk-fng-v').textContent = fng && fng.value != null ? fng.value : '—';
    $('mk-fng-label').textContent = fng && fng.label ? fng.label.toUpperCase() : '—';
    const n = $('mk-fng-needle');
    if (fng && fng.value != null) {
      n.style.left = `calc(${fng.value}% - 3px)`;
      n.style.display = 'block';
    } else {
      n.style.display = 'none';
    }
  }

  // ---------------- canvas helpers ----------------
  function setupCanvas(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return null;                 // hidden page: draw when shown
    const dpr = (window.devicePixelRatio || 1) * 2;   // the stage is CSS-scaled; oversample
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.w = w; ctx.h = h;
    return ctx;
  }

  function drawSpark(canvas, pts) {
    const ctx = setupCanvas(canvas);
    if (!ctx) return;
    const { w, h } = ctx;
    ctx.clearRect(0, 0, w, h);
    if (pts.length < 2) return;
    const vals = pts.map((p) => p[1]);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const y = (v) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
    ctx.strokeStyle = css('--text');
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = (i / (pts.length - 1)) * (w - 1);
      i ? ctx.lineTo(x, y(p[1])) : ctx.moveTo(x, y(p[1]));
    });
    ctx.stroke();
  }

  function fmtAxisTime(t, withYear) {
    const opt = range === '24h' ? { hour: '2-digit', minute: '2-digit', hour12: false }
      : range === '1y' || withYear ? { year: '2-digit', month: 'short', day: withYear ? 'numeric' : undefined }
        : { month: 'numeric', day: 'numeric' };
    if (withYear && range !== '1y') Object.assign(opt, { hour: '2-digit', minute: '2-digit', hour12: false });
    return new Intl.DateTimeFormat('en-US', opt).format(new Date(t));
  }

  // ---------------- candles ----------------
  const key = () => `${chartEx}:${range}`;

  async function loadCandles(force = false) {
    const k = key();
    const [sec, n, every] = RANGES[range];
    const c = cache[k];
    if (!force && c && Date.now() - c.ts < every * 1000) { drawChart(); return; }
    const ex = chartEx, rng = range;
    try {
      const rows = await API.candles[ex](sec, n);
      // newest candle more than three intervals old → treat as failure, not a wrong picture
      const stale = !rows.length || rows[rows.length - 1][0] < Date.now() - 3 * sec * 1000;
      cache[`${ex}:${rng}`] = stale ? { rows: [], ts: Date.now(), error: 'stale' }
                                    : { rows, ts: Date.now() };
    } catch (e) {
      console.warn('[candles]', ex, rng, e.message);
      cache[`${ex}:${rng}`] = { rows: (c && c.rows) || [], ts: Date.now(), error: e.message };
    }
    if (`${ex}:${rng}` === key()) drawChart();
  }

  function layout(w, h, n) {
    const padL = 4, padR = 62, axisH = 14, gap = 8, top = 26;
    const plotW = w - padL - padR;
    const priceH = Math.round((h - axisH - gap) * 0.68);
    const volTop = priceH + gap;
    const volH = h - axisH - volTop;
    const slot = plotW / n;
    return { padL, padR, axisH, top, plotW, priceH, volTop, volH, slot, x: (i) => padL + (i + 0.5) * slot };
  }

  function drawChart() {
    const canvas = $('mk-chart');
    const ctx = setupCanvas(canvas);
    if (!ctx) return;
    const { w, h } = ctx;
    const TEXT = css('--text'), DIM = css('--dim'), BG = css('--bg');
    const UP = css('--up'), DOWN = css('--down');
    const GRID = 'rgba(160,160,160,0.13)';
    ctx.clearRect(0, 0, w, h);
    ctx.font = css('--chart-font');
    ctx.textBaseline = 'middle';

    const c = cache[key()];
    const pts = (c && c.rows) || [];
    if (pts.length < 2) {
      ctx.fillStyle = DIM;
      ctx.textAlign = 'center';
      ctx.fillText(c ? `NO DATA FROM ${NAMES[chartEx]}` : 'LOADING CHART…', w / 2, h / 2);
      return;
    }
    const n = pts.length;
    const L = layout(w, h, n);
    const { padL, padR, axisH, top, plotW, priceH, volTop, volH, x } = L;

    let lo = Math.min(...pts.map((k) => k[3]));
    let hi = Math.max(...pts.map((k) => k[2]));
    const pad = (hi - lo) * 0.05 || hi * 0.01;
    lo -= pad; hi += pad;
    const y = (v) => top + (1 - (v - lo) / (hi - lo)) * (priceH - top - 4);
    const lastY = y(pts[n - 1][4]);

    // grid + right-hand labels (3, recessive); skip one that would hit the last-price tag
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.fillStyle = DIM;
    ctx.textAlign = 'left';
    for (let k = 0; k <= 2; k++) {
      const v = lo + pad + ((hi - lo - 2 * pad) * k) / 2;
      const yy = Math.round(y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(padL + plotW, yy); ctx.stroke();
      if (Math.abs(yy - lastY) > 16) ctx.fillText('$' + Math.round(v).toLocaleString('en-US'), padL + plotW + 4, yy);
    }

    const bodyW = Math.max(1, Math.floor(L.slot * 0.65));
    pts.forEach((k, i) => {
      const [, o, hh, ll, cl] = k;
      const up = cl >= o;
      const cx = Math.round(x(i)) + 0.5;
      ctx.strokeStyle = up ? UP : DOWN;
      ctx.fillStyle = up ? UP : DOWN;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, y(hh)); ctx.lineTo(cx, y(ll)); ctx.stroke();
      const yTop = y(Math.max(o, cl));
      const bh = Math.max(1, y(Math.min(o, cl)) - yTop);
      const bx = cx - bodyW / 2;
      if (up && bodyW >= 3) {
        ctx.fillStyle = BG;
        ctx.fillRect(bx, yTop, bodyW, bh);
        ctx.strokeRect(bx + 0.5, yTop + 0.5, bodyW - 1, Math.max(0, bh - 1));
      } else {
        ctx.fillRect(bx, yTop, bodyW, bh);
      }
    });

    // last price: dashed line + tag on the axis
    const ly = Math.round(lastY) + 0.5;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = TEXT;
    ctx.beginPath(); ctx.moveTo(padL, ly); ctx.lineTo(padL + plotW, ly); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = TEXT;
    ctx.fillRect(padL + plotW + 2, ly - 8, padR - 2, 16);
    ctx.fillStyle = BG;
    ctx.fillText('$' + Math.round(pts[n - 1][4]).toLocaleString('en-US'), padL + plotW + 4, ly);

    ctx.fillStyle = DIM;
    ctx.fillText(`${PAIRS[chartEx]} · ${IV_LABEL[RANGES[range][0]]}`, 262, 9);

    // volume (this exchange only)
    const vmax = Math.max(...pts.map((k) => k[5]), 1e-9);
    ctx.fillStyle = COLORS[chartEx];
    pts.forEach((k, i) => {
      const bh = (k[5] / vmax) * volH;
      ctx.fillRect(Math.round(x(i) - bodyW / 2), volTop + volH - bh, bodyW, bh);
    });
    ctx.fillStyle = DIM;
    ctx.fillText(fmtVol(vmax).replace(' BTC', ''), padL + plotW + 4, volTop + 6);   // unit is on the VOL label
    ctx.fillText('VOL BTC', padL + plotW + 4, volTop + volH - 6);

    // time axis: first, middle, last
    [[0, 'left'], [Math.floor((n - 1) / 2), 'center'], [n - 1, 'right']].forEach(([i, al]) => {
      ctx.textAlign = al;
      const xx = al === 'left' ? padL : al === 'right' ? padL + plotW : x(i);
      ctx.fillText(fmtAxisTime(pts[i][0]), xx, h - axisH / 2);
    });

    // hover: crosshair + OHLC readout
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      const k = pts[hoverIdx];
      const hx = Math.round(x(hoverIdx)) + 0.5;
      ctx.strokeStyle = 'rgba(234,234,234,0.45)';
      ctx.beginPath(); ctx.moveTo(hx, top); ctx.lineTo(hx, volTop + volH); ctx.stroke();
      const lines = [
        fmtAxisTime(k[0], true),
        `O ${fmtUsd(k[1])}  H ${fmtUsd(k[2])}`,
        `L ${fmtUsd(k[3])}  C ${fmtUsd(k[4])}`,
        `VOL ${fmtVol(k[5])}`,
      ];
      ctx.textAlign = 'left';
      const tw = Math.max(...lines.map((s) => ctx.measureText(s).width)) + 12;
      const th = lines.length * 15 + 8;
      let bx = hx + 10;
      if (bx + tw > padL + plotW) bx = hx - 10 - tw;
      const by = top + 2;
      ctx.fillStyle = BG;
      ctx.fillRect(bx, by, tw, th);
      ctx.strokeStyle = css('--primary');
      ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, th - 1);
      ctx.fillStyle = TEXT;
      lines.forEach((s, i) => ctx.fillText(s, bx + 6, by + 11 + i * 15));
    }
  }

  function onHover(e) {
    const canvas = $('mk-chart');
    const c = cache[key()];
    const n = c && c.rows ? c.rows.length : 0;
    if (n < 2) return;
    const r = canvas.getBoundingClientRect();
    // the stage is CSS-scaled: map back to canvas CSS pixels
    const px = (e.clientX - r.left) * (canvas.clientWidth / r.width);
    const L = layout(canvas.clientWidth, canvas.clientHeight, n);
    const i = Math.floor((px - L.padL) / L.slot);
    const next = i >= 0 && i < n ? i : null;
    if (next !== hoverIdx) { hoverIdx = next; drawChart(); }
  }

  // ---------------- selection ----------------
  function setExchange(ex) {
    if (!EXCHANGES.includes(ex)) return;
    chartEx = ex;
    hoverIdx = null;
    document.querySelectorAll('#mk-exsel button').forEach((b) => b.classList.toggle('on', b.dataset.ex === ex));
    EXCHANGES.forEach((e) => $('mk-' + e).classList.toggle('sel', e === ex));
    renderRange();
    drawChart();
    loadCandles();
    App.save({ ex });
  }
  function setRange(r) {
    if (!RANGES[r]) return;
    range = r;
    hoverIdx = null;
    document.querySelectorAll('#mk-ranges button').forEach((b) => b.classList.toggle('on', b.dataset.range === r));
    drawChart();
    loadCandles();
    App.save({ range: r });
  }

  function redraw() {
    drawChart();
    renderVix();
  }

  function init(settings) {
    if (settings.ex && EXCHANGES.includes(settings.ex)) chartEx = settings.ex;
    if (settings.range && RANGES[settings.range]) range = settings.range;
    document.querySelectorAll('#mk-exsel button').forEach((b) =>
      b.addEventListener('click', () => setExchange(b.dataset.ex)));
    document.querySelectorAll('#mk-ranges button').forEach((b) =>
      b.addEventListener('click', () => setRange(b.dataset.range)));
    EXCHANGES.forEach((ex) => $('mk-' + ex).addEventListener('click', () => setExchange(ex)));
    const canvas = $('mk-chart');
    canvas.addEventListener('mousemove', onHover);
    canvas.addEventListener('mouseleave', () => { hoverIdx = null; drawChart(); });

    setExchange(chartEx);
    setRange(range);
    renderTickers(); renderVix(); renderFng();

    pollTickers(); setInterval(pollTickers, TICKER_MS);
    pollVix(); setInterval(pollVix, VIX_MS);
    pollFng(); setInterval(pollFng, FNG_MS);
    setInterval(() => loadCandles(), 30000);   // each range refreshes on its own schedule
  }

  return {
    init, redraw,
    onTickers: (fn) => listeners.push(fn),
    status: () => EXCHANGES.some((ex) => tickers[ex] && tickers[ex].online),
  };
})();
