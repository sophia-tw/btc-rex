/* ============================================================
   notch.js — macOS notch mode.
   Collapsed: price on the left of the notch, 24 h change on the right.
   Open: the whole app hangs below the notch. The Rust side (notch.rs) watches
   the cursor and tells us when to open or close ("notch" events).
   A small green toy dinosaur holding an orange pill walks along a lane under
   the notch when it is open, and in the middle of a drawn notch on screens
   without one. When the price ticks up it hops and breathes fire; when it
   ticks down it drops the pill and shivers; with no data it dozes.

   Browser preview (no Tauri): ?notch=fake or ?notch=real, plus &open to start
   open; hovering the shape opens it; &mood=happy|sad|sleepy holds a mood.
   ============================================================ */
window.Notch = (function () {
  const T = window.__TAURI__;
  const qs = new URLSearchParams(location.search);
  const native = !!window.__BTC_REX_NOTCH__;
  const preview = !native && qs.has('notch');
  const enabled = native || preview;
  const PRICE_ORDER = ['coinbase', 'bitfinex', 'binance'];   // same as the ON-CHAIN page

  let lastPrice = null;
  let moodTimer = null;
  const heldMood = preview && qs.get('mood');
  const $ = (id) => document.getElementById(id);

  function apply(g) {
    if (!g) return;
    const r = document.documentElement.style;
    r.setProperty('--nw', g.notch_w + 'px');
    r.setProperty('--nh', g.notch_h + 'px');
    r.setProperty('--wing', g.wing + 'px');
    r.setProperty('--pw', g.panel_w + 'px');
    r.setProperty('--ph', g.panel_h + 'px');
    $('notch').classList.toggle('fake', !g.real);
    if (window.Fit) Fit.fit();
  }

  function setOpen(on) {
    const el = $('notch');
    if (el.classList.contains('open') === on) return;
    el.classList.toggle('open', on);
    // canvases cannot be measured while hidden: draw once the panel has grown
    if (on) setTimeout(() => PageMarket.redraw(), 280);
  }

  // An original toy-style dinosaur, 22×14 pixels, facing right: big head,
  // wide grin, round belly, holding an orange pill at 45°.
  // g body, d shade (chin, neck, arm), y belly, p eye, m mouth.
  // Legs come in two walking frames; fire comes out of the grin (x = 18).
  // The arm and pill are their own piece (x 15, y 6..11): they bob with each
  // step, and the pill drops when the price falls.
  const DINO = [
    '..........gggggg......',
    '.........gggggggg.....',
    '.........gggpggggg....',
    '.........gggpggggg....',
    '.........gmmmmmmmg....',
    '..........dyyyyyd.....',
    '..........ddd.........',
    'g.......ggggd.........',
    'gg.....gggyyyyg.......',
    '.gg...ggyyyyyyg.......',
    '..gggggggyyyyyg.......',
    '....ggggggyyyg........',
  ];
  const PILL = [                        // o orange half, h its highlight, W white half
    '.....WW',
    '....WWW',
    '...ooW.',
    '..ooo..',
    '.hoo...',
    '.o.....',
  ];
  const LEGS_A = ['.....gg....gg.........', '.....ggg...ggg........'];
  const LEGS_B = ['......gg..gg..........', '......ggg.ggg.........'];
  const FIRE = [                       // [row, y], drawn from x = 18, above the pill
    ['..y.o..r', 2], ['yyyoooorr', 3], ['yyyyyooorrr', 4], ['.yyyooor.r', 5],
  ];
  const COLORS = { g: '#5ECF5A', d: '#2F8F35', y: '#B9EE8F', p: '#0b0c0d', m: '#1d4d1f', o: '#F7931A', h: '#FFC27A', W: '#FFF4E6', r: '#FF5A3C', f: '#FFE066' };

  function pixels(rows, y0 = 0, x0 = 0, flame = false) {
    let out = '';
    rows.forEach((row, j) => [...row].forEach((c, i) => {
      if (c === '.') return;
      const fill = flame && c === 'y' ? COLORS.f : COLORS[c];
      const cls = c === 'p' ? ' class="eye"' : '';
      out += `<rect x="${x0 + i}" y="${y0 + j}" width="1.04" height="1.04" fill="${fill}"${cls}/>`;
    }));
    return out;
  }

  function buildDino() {
    const fire = FIRE.map(([row, y]) => pixels([row], y, 18, true)).join('');
    const html =
      `<span class="rex"><svg viewBox="0 0 30 14" width="45" height="21" shape-rendering="crispEdges" aria-hidden="true">` +
      pixels(DINO) +
      `<g class="legs a">${pixels(LEGS_A, 12)}</g>` +
      `<g class="legs b">${pixels(LEGS_B, 12)}</g>` +
      `<g class="hand">${pixels(['dd'], 9, 15)}<g class="pill">${pixels(PILL, 6, 15)}</g></g>` +
      `<g class="fire">${fire}</g>` +
      `</svg><i class="zz">z</i></span>`;
    $('n-face').innerHTML = html;      // collapsed, on a drawn notch
    $('n-lane').innerHTML = html;      // open, below the notch, on every screen
  }

  const boxes = () => document.querySelectorAll('.rexbox');

  function mood(name, ms) {
    if (heldMood && name !== heldMood) return;   // preview: keep the requested mood
    boxes().forEach((b) => { b.classList.remove('happy', 'sad', 'sleepy'); if (name) b.classList.add(name); });
    clearTimeout(moodTimer);
    if (ms) moodTimer = setTimeout(() => boxes().forEach((b) => b.classList.remove(name)), ms);
  }

  function onTickers(t) {
    const ex = PRICE_ORDER.find((e) => t[e] && t[e].online && t[e].price);
    if (!ex) { mood('sleepy'); return; }
    const d = t[ex];
    const price = Math.round(d.price);
    $('n-price').textContent = '₿ ' + price.toLocaleString('en-US');
    const chg = $('n-chg');
    if (typeof d.change_pct === 'number') {
      chg.textContent = (d.change_pct >= 0 ? '▲' : '▼') + Math.abs(d.change_pct).toFixed(2) + '%';
      chg.className = 'n-wing n-right ' + (d.change_pct >= 0 ? 'up' : 'down');
    }
    if (lastPrice !== null && price !== lastPrice) mood(price > lastPrice ? 'happy' : 'sad', 2500);
    else if ($('n-face').classList.contains('sleepy')) mood(null);
    lastPrice = price;
  }

  function blink() {
    boxes().forEach((b) => b.classList.add('blink'));
    setTimeout(() => boxes().forEach((b) => b.classList.remove('blink')), 140);
    setTimeout(blink, 3000 + Math.random() * 4000);
  }

  function previewHover() {
    let timer = null;
    const el = $('notch');
    el.addEventListener('mouseenter', () => { clearTimeout(timer); timer = setTimeout(() => setOpen(true), 150); });
    el.addEventListener('mouseleave', () => {
      clearTimeout(timer);
      if (!document.body.classList.contains('notch-pinned')) timer = setTimeout(() => setOpen(false), 400);
    });
  }

  function init() {
    if (!enabled) return false;
    document.body.classList.add('notch');
    if (preview) document.body.classList.add('notch-preview');
    $('notch').hidden = false;
    $('n-body').appendChild($('stage'));
    PageMarket.onTickers(onTickers);

    if (native) {
      T.core.invoke('notch_state').then((s) => { if (s) { apply(s.geom); setOpen(!!s.expanded); } });
      T.event.listen('notch', (e) => { apply(e.payload.geom); setOpen(!!e.payload.expanded); });
    } else {
      const real = qs.get('notch') === 'real';
      const nh = real ? 32 : 24;
      apply({ real, notch_w: real ? 185 : 150, notch_h: nh, wing: 92, panel_w: 680, panel_h: nh + 436 });
      previewHover();
      if (qs.has('open')) setOpen(true);
    }
    buildDino();
    if (heldMood) mood(heldMood);
    setTimeout(blink, 2500);
    return true;
  }

  /** PIN in notch mode: stay open when the cursor leaves. */
  async function setPinned(on) {
    document.body.classList.toggle('notch-pinned', on);
    if (native) {
      try { await T.core.invoke('notch_set_pinned', { pinned: on }); } catch (e) { console.warn('[pin]', e); return false; }
    }
    return on;
  }

  function quit() {
    if (native) T.core.invoke('quit');
  }

  return { init, setPinned, quit, enabled: () => enabled };
})();
