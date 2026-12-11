/* ============================================================
   BITCOIN STATUS — chain data from mempool.space, price from the exchanges.
   Price prefers a true USD market (Coinbase, then Bitfinex), then Binance (USDT).
   On failure the last values stay, dimmed, with an OFFLINE badge.
   ============================================================ */
window.PageBitcoin = (function () {
  const HALVING_INTERVAL = 210000;
  const POLL_MS = 60000;
  const PRICE_ORDER = [['coinbase', 'Coinbase BTC-USD'], ['bitfinex', 'Bitfinex BTC-USD'], ['binance', 'Binance BTC-USDT']];

  let chain = null;
  let online = false;
  let lastUpdate = '--:--';
  let lastPrice = null;

  const $ = (id) => document.getElementById('mc-' + id);
  const set = (id, txt) => { const el = $(id); if (el) el.textContent = txt; };

  function fmtAgo(sec) {
    if (sec < 0) sec = 0;
    if (sec < 60) return `${Math.floor(sec)}s ago`;
    const m = Math.floor(sec / 60);
    return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ${m % 60}m ago`;
  }
  const hhmm = () => new Date().toTimeString().slice(0, 5);

  function render() {
    document.getElementById('mine-grid').classList.toggle('offline', !online && !!chain);
    const badge = $('offline');
    badge.classList.toggle('show', !online && !!chain);
    badge.textContent = `⚠ OFFLINE · LAST UPDATE ${lastUpdate}`;
    if (!chain) return;
    set('bh', chain.height.toLocaleString('en-US'));
    set('bh-sub', `${(HALVING_INTERVAL - (chain.height % HALVING_INTERVAL)).toLocaleString('en-US')} blocks to halving`);
    set('hash', chain.hashrate.toFixed(0) + ' EH/s');
    set('diff', chain.difficulty.toFixed(2) + ' T');
    const chg = chain.retargetChange;
    set('diff-sub', `retarget in ${chain.retargetIn.toLocaleString('en-US')} blocks`
      + (typeof chg === 'number' ? ` · est ${chg > 0 ? '+' : ''}${chg.toFixed(1)}%` : ''));
    set('fee', `${chain.fees.low} / ${chain.fees.medium} / ${chain.fees.high}`);
    set('lastblock', chain.pool);
    set('lastblock-sub', `${chain.txCount.toLocaleString('en-US')} txs · ${fmtAgo(Date.now() / 1000 - chain.blockTs)}`);
  }

  function flash(el, cls) {
    el.classList.remove('up', 'down', 'flash');
    void el.offsetWidth;          // reflow to replay the animation
    el.classList.add(cls);
  }

  async function poll() {
    const prevHeight = chain ? chain.height : 0;
    try {
      chain = await API.chain();
      online = true;
      lastUpdate = hhmm();
    } catch (e) {
      console.warn('[chain]', e.message);
      online = false;
    }
    render();
    if (chain && prevHeight && chain.height > prevHeight) flash(document.getElementById('cell-bh'), 'flash');
  }

  function onTickers(t) {
    const pick = PRICE_ORDER.find(([ex]) => t[ex] && t[ex].online && t[ex].price);
    if (!pick) return;
    const price = Math.round(t[pick[0]].price);
    set('price', '$' + price.toLocaleString('en-US'));
    set('price-src', pick[1]);
    const hero = document.querySelector('.price-hero');
    if (lastPrice !== null && price !== lastPrice) {
      hero.classList.remove('up', 'down');
      void hero.offsetWidth;
      hero.classList.add(price > lastPrice ? 'up' : 'down');
      setTimeout(() => hero.classList.remove('up', 'down'), 1500);
    }
    lastPrice = price;
  }

  function init() {
    PageMarket.onTickers(onTickers);
    poll();
    setInterval(poll, POLL_MS);
    setInterval(render, 15000);   // keep "N m ago" fresh
  }

  return { init, status: () => online };
})();
