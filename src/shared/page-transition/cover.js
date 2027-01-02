/**
 * cover.js - builds the page cover. Used by leave.js (old page) and enter.js (new page), so both
 * draw exactly the same picture in the same place and the change of page cannot be seen.
 */
(function () {
  'use strict';
  var KEY = 'ss-page-cover', FRESH_MS = 15000;

  function fit(size) {                       // where the picture rests: the same sum on both pages
    var k = Math.min(1, innerWidth * 0.8 / size.w, innerHeight * 0.56 / size.h);
    var w = size.w * k, h = size.h * k;
    return { x: (innerWidth - w) / 2, y: innerHeight * 0.46 - h / 2, w: w, h: h };
  }

  /* look: { bg, ink, name, src, w, h }, all optional. Returns the cover's elements. */
  function build(look) {
    var root = document.createElement('div'), bg = document.createElement('div'), img = null, rest = null;
    root.id = 'ss-cover';
    bg.className = 'ss-cover-bg';
    if (look.bg) bg.style.background = look.bg;
    if (look.ink) root.style.color = look.ink;
    root.appendChild(bg);
    if (look.src) {
      rest = fit({ w: look.w || 420, h: look.h || 367 });
      img = document.createElement('img');
      img.alt = ''; img.decoding = 'sync'; img.src = look.src;
      img.style.cssText = 'left:' + rest.x + 'px;top:' + rest.y + 'px;width:' + rest.w + 'px;height:' + rest.h + 'px';
      root.appendChild(img);
    }
    var below = rest ? rest.y + rest.h + 20 : innerHeight / 2, name = document.createElement('p'), wait = document.createElement('div');
    name.className = 'ss-cover-name'; name.textContent = look.name || ''; name.style.top = below + 'px';
    name.setAttribute('role', 'status');
    wait.className = 'ss-cover-wait'; wait.style.top = below + 44 + 'px';
    root.appendChild(name); root.appendChild(wait);
    document.documentElement.appendChild(root);
    return { root: root, bg: bg, img: img, name: name, rest: rest };
  }

  /* Plays an animation and keeps its last frame. */
  function play(el, frames, ms, delay) {
    return el.animate(frames, { duration: ms, delay: delay || 0, easing: 'cubic-bezier(.4, 0, .15, 1)', fill: 'both' });
  }

  function lift(cover) {                     // fade the cover away and remove it
    cover.root.style.pointerEvents = 'none';
    if (cover.img && !calm()) play(cover.img, [{ transform: 'none' }, { transform: 'translate(-3%, -3%) scale(1.06)' }], 650);
    play(cover.root, [{ opacity: 1 }, { opacity: 0 }], 650).onfinish = function () { cover.root.remove(); };
  }

  function calm() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function page(url) { return new URL(url, location.href).pathname.replace(/index(\.html)?$/, '').replace(/\/$/, ''); }

  /* The look travels in sessionStorage, for one page change only. */
  function save(url, look) {
    look.to = page(url); look.at = Date.now();
    try { sessionStorage.setItem(KEY, JSON.stringify(look)); }
    catch (_) {                              // no room for the picture: go without it
      look.src = null;
      try { sessionStorage.setItem(KEY, JSON.stringify(look)); } catch (__) {}
    }
  }
  function take() {
    try {
      var look = JSON.parse(sessionStorage.getItem(KEY));
      sessionStorage.removeItem(KEY);
      return look && look.to === page(location.href) && Date.now() - look.at < FRESH_MS ? look : null;
    } catch (_) { return null; }
  }

  window.SSCover = { build: build, play: play, lift: lift, calm: calm, page: page, save: save, take: take };
})();
