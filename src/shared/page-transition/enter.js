/**
 * enter.js - the new page's half. Runs in <head>, so the cover is there from the first frame,
 * and lifts it once the page's 3D scene is drawn and running smoothly.
 *
 * Simulator: <script src=".../enter.js" data-name="NMOS" data-picture="nmos"></script>
 * Homepage:  <script src=".../enter.js" data-home></script>   (no cover unless coming from a simulator)
 */
(function () {
  'use strict';
  var me = document.currentScript, home = 'home' in me.dataset, look = window.SSCover.take();
  if (!look && home) return;
  look = look || {};
  var carried = !!look.src, LEAST_MS = 350, MOST_MS = 12000, SETTLE_MS = 1200;
  if (!home) {
    look.name = look.name || me.dataset.name;
    look.src = look.src || new URL('../home/img/' + me.dataset.picture + '.webp', me.src).href;
  }
  var cover = window.SSCover.build(look), born = performance.now(), lifted = false;
  if (cover.img && !carried) window.SSCover.play(cover.img, [{ opacity: 0 }, { opacity: 1 }], 300);

  function lift() {
    if (lifted) return;
    lifted = true;
    setTimeout(function () { window.SSCover.lift(cover); }, Math.max(0, LEAST_MS - (performance.now() - born)));
  }

  /* A simulator is drawn when it has a canvas and its own loading screen, if any, is gone. */
  function drawn() {
    if (document.readyState === 'loading') return false;
    if (home) return true;
    var loader = document.getElementById('loading') || document.getElementById('oxidation-loading');
    return !!document.querySelector('canvas') && (!loader || getComputedStyle(loader).display === 'none' || getComputedStyle(loader).opacity === '0');
  }

  /* Then wait for three quick frames in a row, so the fade does not stutter. */
  function settle() {
    var quick = 0, last = 0;
    setTimeout(lift, SETTLE_MS);
    requestAnimationFrame(function frame(now) {
      quick = last && now - last < 40 ? quick + 1 : 0; last = now;
      if (quick >= 3) lift(); else if (!lifted) requestAnimationFrame(frame);
    });
  }

  var watch = setInterval(function () { if (drawn()) { clearInterval(watch); settle(); } }, 40);
  setTimeout(function () { clearInterval(watch); lift(); }, MOST_MS);     // never trap a visitor behind the cover
})();
