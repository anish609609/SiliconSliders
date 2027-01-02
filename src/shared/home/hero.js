/**
 * hero.js - homepage controls: the device picks, the take-apart slider and the simulator filter.
 * Picking a device also switches the page to that device's color palette (css/home.css).
 * The page works without WebGL or three.js: the poster picture and every link stay.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement, range = $('hero-range'), out = $('hero-range-out'), stage = $('hero-stage');
  var picks = [].slice.call(document.querySelectorAll('.pick')), poster = $('hero-poster');
  var LABEL = { crystal: 'a silicon crystal', diode: 'a PN diode', nmos: 'an NMOS transistor', inverter: 'a CMOS inverter', lvdt: 'an LVDT position sensor' };
  var view = null, now = 'nmos', wanted = 'nmos', shownByPerson = false;

  /* ---------- filter ---------- */
  var filters = [].slice.call(document.querySelectorAll('[data-filter]')), tiles = [].slice.call(document.querySelectorAll('#tiles > li'));
  filters.forEach(function (b) {
    b.addEventListener('click', function () {
      filters.forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      tiles.forEach(function (t) { t.hidden = b.dataset.filter !== 'all' && t.dataset.group !== b.dataset.filter; });
    });
  });

  /* ---------- slider ---------- */
  function paint() {
    var f = range.value / 100;
    range.style.setProperty('--fill', range.value + '%');
    var n = now === 'crystal' && view ? view.count(f) : 0;
    out.textContent = now === 'crystal' ? (n ? n + ' atoms' : '') : range.value + '%';
    range.setAttribute('aria-valuetext', out.textContent);
  }
  range.addEventListener('input', function () {
    shownByPerson = true;
    if (view) view.setAmount(range.value / 100, true);
    paint();
  });

  /* ---------- device picks ---------- */
  function load(id, done) {
    if (id === 'crystal' || (window.SSHomeModels && window.SSHomeModels[id])) return done();
    var s = document.createElement('script');
    s.src = 'src/shared/home/models/' + id + '.js?v=2';
    s.onload = done;
    document.head.appendChild(s);
  }
  function accent() { if (view) view.setAccent(getComputedStyle(root).getPropertyValue('--rim').trim() || '#ffffff'); }

  function pick(btn) {
    var id = btn.dataset.device;
    if (id === wanted) return;
    wanted = id;
    picks.forEach(function (p) { p.setAttribute('aria-pressed', String(p === btn)); });
    $('hero-open').href = btn.dataset.href;
    $('hero-open-text').textContent = 'Open ' + btn.textContent.trim();
    load(id, function () {
      if (wanted !== id) return;                 // a later click won
      now = id;
      root.setAttribute('data-device', id);
      $('hero-range-name').textContent = id === 'crystal' ? 'Grow the crystal' : 'Take it apart';
      stage.setAttribute('aria-label', '3D model of ' + LABEL[id] + '. Drag, or use the arrow keys, to turn it.');
      if (view) { view.show(id); accent(); }
      else poster.src = 'src/shared/home/img/' + id + '.webp?v=2';
      paint();
    });
  }
  picks.forEach(function (b) { b.addEventListener('click', function () { pick(b); }); });

  /* The Open button takes the model along to the simulator's page (page-transition/leave.js). */
  $('hero-open').coverPicture = function () {
    var shot = view && view.snapshot();
    if (shot) { shot.hide = $('hero-canvas'); return shot; }
    return { src: poster.src };
  };

  /* ---------- 3D ---------- */
  function start() {
    if (!window.THREE || !window.SSHomeScene || !window.SSHomeModels) return;
    try { view = window.SSHomeScene.create($('hero-canvas'), { stage: stage }); } catch (_) { view = null; return; }
    var light = function (t) { view.setTheme(t === 'light'); accent(); };
    light(root.getAttribute('data-theme'));
    window.onPlatformThemeChange = light;
    view.show(now);
    root.classList.add('has-3d');

    /* opening move: the slider travels to the middle once, unless the visitor is already using it */
    var goal = 62, t0 = 0, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function glide(t) {
      if (shownByPerson) return;
      t0 = t0 || t;
      var k = calm ? 1 : Math.min(1, Math.max(0, (t - t0 - 250) / 1500)), e = 1 - Math.pow(1 - k, 3);
      range.value = Math.round(goal * e);
      view.setAmount(goal * e / 100, true); paint();
      if (k < 1) requestAnimationFrame(glide);
    }
    requestAnimationFrame(glide);

    stage.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [-.2, 0], ArrowRight: [.2, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] }[e.key];
      if (d) { e.preventDefault(); view.turn(d[0], d[1]); }
    });
    if (matchMedia('(hover: hover)').matches) {
      $('hero').addEventListener('pointermove', function (e) {
        view.lean(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
      });
    }
  }
  if (window.THREE || document.readyState === 'complete') start();
  else window.addEventListener('DOMContentLoaded', start);
  paint();
})();
