/* ============================================================
   app.js — pages, auto-switch, keep-on-top, remembered settings.
   Keys: ←/→ or 1/2 switch pages, A auto, P pin.
   ============================================================ */
window.App = (function () {
  const STORE = 'btc-rex-settings';
  const AUTO_MS = 20000;
  let settings = { page: 0, auto: false, pin: false, ex: 'binance', range: '7d' };
  let autoTimer = null;

  try { Object.assign(settings, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (_) { /* fresh start */ }
  // Preview overrides for screenshots: ?page=1&ex=coinbase&range=1y
  const qs = new URLSearchParams(location.search);
  if (qs.has('page')) settings.page = +qs.get('page');
  ['ex', 'range'].forEach((k) => { if (qs.has(k)) settings[k] = qs.get(k); });

  function save(patch) {
    Object.assign(settings, patch);
    try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch (_) { /* private mode */ }
  }

  const $ = (id) => document.getElementById(id);

  function showPage(idx) {
    document.querySelectorAll('.page').forEach((el, i) => el.classList.toggle('active', i === idx));
    document.querySelectorAll('[data-goto]').forEach((b) => b.classList.toggle('on', +b.dataset.goto === idx));
    save({ page: idx });
    // canvases cannot be measured while hidden: draw once visible
    requestAnimationFrame(() => PageMarket.redraw());
  }

  function setAuto(on) {
    clearInterval(autoTimer);
    if (on) autoTimer = setInterval(() => showPage(settings.page === 0 ? 1 : 0), AUTO_MS);
    $('tb-auto').classList.toggle('on', on);
    save({ auto: on });
  }

  async function setPin(on) {
    const win = window.__TAURI__ && window.__TAURI__.window;
    if (Notch.enabled()) {
      on = await Notch.setPinned(on);  // notch mode: stay open when the cursor leaves
    } else if (win) {
      try { await win.getCurrentWindow().setAlwaysOnTop(on); }
      catch (e) { console.warn('[pin]', e); on = false; }
    } else {
      on = false;                      // plain browser: nothing to pin
    }
    $('tb-pin').classList.toggle('on', on);
    save({ pin: on });
  }

  function updateStatus() {
    const up = PageMarket.status() || PageBitcoin.status();
    $('conn-dot').classList.toggle('down', !up);
    $('tb-status').textContent = up ? '' : 'OFFLINE';
  }

  function init() {
    document.querySelectorAll('[data-goto]').forEach((b) =>
      b.addEventListener('click', () => showPage(+b.dataset.goto)));
    $('tb-auto').addEventListener('click', () => setAuto(!settings.auto));
    $('tb-pin').addEventListener('click', () => setPin(!settings.pin));
    $('tb-quit').addEventListener('click', () => Notch.quit());
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === '1') showPage(0);
      else if (k === 'arrowright' || k === '2') showPage(1);
      else if (k === 'a') setAuto(!settings.auto);
      else if (k === 'p') setPin(!settings.pin);
    });
    window.addEventListener('resize', () => requestAnimationFrame(() => PageMarket.redraw()));

    if (Notch.init()) $('tb-pin').title = 'Keep open when the cursor leaves';
    PageMarket.init(settings);
    PageBitcoin.init();
    showPage(settings.page === 1 ? 1 : 0);
    setAuto(!!settings.auto);
    if (settings.pin) setPin(true);
    setInterval(updateStatus, 5000);
  }

  return { init, save };
})();

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => App.init());
} else {
  App.init();
}
