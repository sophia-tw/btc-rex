/* ============================================================
   api.js — every public data source, normalised.
   In the app, requests go through Tauri's HTTP plugin (no CORS limits; the
   allowed URLs are listed in src-tauri/capabilities/default.json). Opened in a
   plain browser it falls back to window.fetch, where Yahoo (VIX) will fail.
   All sources are read-only and need no account or key.
   ============================================================ */
window.API = (function () {
  const tauriHttp = window.__TAURI__ && window.__TAURI__.http;
  const doFetch = tauriHttp ? tauriHttp.fetch : window.fetch.bind(window);
  const UA = { 'User-Agent': 'Mozilla/5.0 (BTC Rex)' };

  async function get(url, { headers = {}, text = false } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await doFetch(url, { method: 'GET', headers, signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await (text ? res.text() : res.json());
    } finally {
      clearTimeout(timer);
    }
  }
  const getJSON = (url, opts) => get(url, opts);
  const getText = (url) => get(url, { text: true });

  // ---------------- tickers: {price, change_pct, volume_btc, high, low} ----------------
  // Volume is in BTC everywhere so the three can be compared.
  const tickers = {
    async binance() {
      const j = await getJSON('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT');
      return { price: +j.lastPrice, change_pct: +j.priceChangePercent, volume_btc: +j.volume,
               high: +j.highPrice, low: +j.lowPrice };
    },
    async coinbase() {
      // stats are a rolling 24 h: open / high / low / last / volume
      const j = await getJSON('https://api.exchange.coinbase.com/products/BTC-USD/stats', { headers: UA });
      const last = +j.last, open = +j.open;
      return { price: last, change_pct: open ? (last / open - 1) * 100 : 0, volume_btc: +j.volume,
               high: +j.high, low: +j.low };
    },
    async bitfinex() {
      // [BID, BID_SIZE, ASK, ASK_SIZE, DAILY_CHANGE, DAILY_CHANGE_RELATIVE, LAST_PRICE, VOLUME, HIGH, LOW]
      const j = await getJSON('https://api-pub.bitfinex.com/v2/ticker/tBTCUSD');
      return { price: +j[6], change_pct: +j[5] * 100, volume_btc: +j[7], high: +j[8], low: +j[9] };
    },
  };

  // ---------------- candles: [[t_ms, open, high, low, close, volume_btc], ...] oldest first ----------------
  const BINANCE_IV = { 900: '15m', 3600: '1h', 21600: '6h', 86400: '1d' };
  const BITFINEX_IV = { 900: '15m', 3600: '1h', 21600: '6h', 86400: '1D' };
  const iso = (s) => new Date(s * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');

  const candles = {
    async binance(sec, n) {
      const j = await getJSON(`https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=${BINANCE_IV[sec]}&limit=${n}`);
      return j.map((k) => [+k[0], +k[1], +k[2], +k[3], +k[4], +k[5]]);
    },
    async coinbase(sec, n) {
      // [time, low, high, open, close, volume], newest first, at most 300 per request
      const rows = new Map();
      let end = Math.floor(Date.now() / 1000);
      let remaining = n;
      while (remaining > 0) {
        const chunk = Math.min(remaining, 300);
        const start = end - sec * chunk;
        const j = await getJSON(
          `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=${sec}&start=${iso(start)}&end=${iso(end)}`,
          { headers: UA });
        j.forEach((k) => rows.set(k[0] * 1000, [k[0] * 1000, +k[3], +k[2], +k[1], +k[4], +k[5]]));
        end = start;
        remaining -= chunk;
      }
      return [...rows.keys()].sort((a, b) => a - b).map((t) => rows.get(t)).slice(-n);
    },
    async bitfinex(sec, n) {
      // [MTS, OPEN, CLOSE, HIGH, LOW, VOLUME]. Not sort=1: without a start time that returns
      // the oldest history (2013). Default order is newest first; flip it ourselves.
      const j = await getJSON(`https://api-pub.bitfinex.com/v2/candles/trade:${BITFINEX_IV[sec]}:tBTCUSD/hist?limit=${n}`);
      return j.map((k) => [+k[0], +k[1], +k[3], +k[4], +k[2], +k[5]]).sort((a, b) => a[0] - b[0]);
    },
  };

  // ---------------- VIX (Yahoo Finance, ~15 min delayed) ----------------
  async function vix() {
    const j = await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/%5EVIX?range=3mo&interval=1d',
                            { headers: UA });
    const res = j.chart.result[0];
    const closes = res.indicators.quote[0].close;
    const history = res.timestamp.map((t, i) => [t * 1000, closes[i]]).filter((p) => p[1] != null);
    const value = +res.meta.regularMarketPrice;
    // previous close = the last daily close from a trading day before the quote's day
    // (compare exchange-local dates; the closes are floats, so never compare values)
    const off = (res.meta.gmtoffset || 0) * 1000;
    const day = (ms) => new Date(ms + off).toISOString().slice(0, 10);
    const quoteDay = day(res.meta.regularMarketTime * 1000);
    const before = history.filter((p) => day(p[0]) < quoteDay);
    const prev = before.length ? before[before.length - 1][1] : null;
    return { value, prev_close: prev, change_pct: prev ? (value / prev - 1) * 100 : null, history };
  }

  // ---------------- Fear & Greed (alternative.me, daily) ----------------
  async function fearGreed() {
    const j = await getJSON('https://api.alternative.me/fng/?limit=1');
    const d = j.data[0];
    return { value: +d.value, label: d.value_classification, ts: +d.timestamp * 1000 };
  }

  // ---------------- chain (mempool.space) ----------------
  async function chain() {
    const base = 'https://mempool.space/api';
    const [heightTxt, fees, diffAdj, hashrate, blocks] = await Promise.all([
      getText(base + '/blocks/tip/height'),
      getJSON(base + '/v1/fees/recommended'),
      getJSON(base + '/v1/difficulty-adjustment'),
      getJSON(base + '/v1/mining/hashrate/3d'),
      getJSON(base + '/v1/blocks'),
    ]);
    const tip = blocks[0] || {};
    return {
      height: parseInt(heightTxt, 10),
      hashrate: hashrate.currentHashrate / 1e18,          // H/s → EH/s
      difficulty: hashrate.currentDifficulty / 1e12,      // → T
      retargetIn: diffAdj.remainingBlocks,
      retargetChange: diffAdj.difficultyChange,           // %
      fees: { low: fees.hourFee, medium: fees.halfHourFee, high: fees.fastestFee },
      pool: (tip.extras && tip.extras.pool && tip.extras.pool.name) || '—',
      txCount: tip.tx_count || 0,
      blockTs: tip.timestamp || 0,
    };
  }

  return { tickers, candles, vix, fearGreed, chain };
})();
