/* fit.js — scale the 800×480 stage to the window, centred, never distorted.
   Close to 1 it stays at exactly 1 so text stays crisp.
   In notch mode it fits the open panel below the notch instead. */
window.Fit = (function () {
  const BASE_W = 800;
  const BASE_H = 480;

  function fit() {
    const stage = document.getElementById('stage');
    if (!stage) return;
    let w = window.innerWidth;
    let h = window.innerHeight;
    if (document.body.classList.contains('notch')) {
      const css = getComputedStyle(document.documentElement);
      const px = (v, d) => parseFloat(css.getPropertyValue(v)) || d;
      w = px('--pw', 680) - 28;                    // .n-body side padding
      h = px('--ph', 470) - px('--nh', 32) - px('--lane', 26) - 18;   // below the notch and the dino's lane
    }
    const k = Math.min(w / BASE_W, h / BASE_H);
    const scale = Math.abs(k - 1) < 0.02 ? 1 : k;
    stage.style.transform = `scale(${scale})`;
    stage.style.transformOrigin = document.body.classList.contains('notch') ? 'top center' : 'center center';
  }

  window.addEventListener('resize', fit);
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', fit);
  } else {
    fit();
  }
  return { fit };
})();
