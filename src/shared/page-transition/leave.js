/**
 * leave.js - the old page's half. A click on a link to a simulator, or back to the homepage, grows a
 * cover out of what was clicked, then changes the page. enter.js shows the same cover on the other side.
 *
 * A link can bring its own picture with link.coverPicture = function () { return { src, rect, hide } }.
 * home/hero.js does that with the live 3D model. Tiles use the picture inside them.
 */
(function () {
  'use strict';
  var C = window.SSCover, MOVE_MS = 520, active = null;
  if (!C || !document.documentElement.animate) return;       // old browser: links work as plain links

  function goesInside(link) {
    var to = new URL(link.href, location.href);
    if (to.protocol !== location.protocol || to.host !== location.host || link.target || link.hasAttribute('download')) return false;
    return C.page(to.href) !== C.page(location.href) && (/\/src\/modules\//.test(to.pathname) || /\/(index(\.html)?)?$/.test(to.pathname));
  }

  /* As a data URL the picture is ready in the new page's first frame. */
  function copy(img) {
    try {
      var c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.9);
    } catch (_) { return img.src; }                          // file:// pages may not read pixels
  }

  function pictureOf(link) {
    if (link.coverPicture) return link.coverPicture();
    var own = link.querySelector('img[src*="/home/img/"]');
    if (own) return own.naturalWidth ? { src: copy(own), rect: own.getBoundingClientRect(), hide: own } : null;
    var tile = [].slice.call(document.querySelectorAll('a.tile img')).filter(function (i) { return i.closest('a').href === link.href && i.naturalWidth; })[0];
    return tile ? { src: copy(tile) } : null;                // a text link borrows its tile's picture
  }

  function look(link, pic) {
    var tile = link.matches('.tile'), from = getComputedStyle(tile ? link : document.body);
    var name = link.querySelector('.tile-name') || link;
    var toModule = /\/src\/modules\//.test(link.pathname);
    var size = pic && pic.rect && !tile ? { w: pic.rect.width * 0.86, h: pic.rect.height * 0.86 } : { w: 460, h: 402 };
    return { bg: from.backgroundColor, ink: from.color, name: toModule ? name.textContent.trim().replace(/^Open /, '') : 'SiliconSliders',
      src: toModule && pic ? pic.src : null, w: size.w, h: size.h };
  }

  function leave(link) {
    var pic = pictureOf(link), l = look(link, pic), cover = C.build(l), calm = C.calm(), box = link.getBoundingClientRect();
    active = { cover: cover, hidden: pic && pic.hide };
    if (link.matches('.tile') && !calm) {                    // the tile itself grows into the page
      var edge = [box.top, innerWidth - box.right, innerHeight - box.bottom, box.left].map(function (n) { return Math.max(0, n) + 'px'; }).join(' ');
      C.play(cover.bg, [{ clipPath: 'inset(' + edge + ')' }, { clipPath: 'inset(0px 0px 0px 0px)' }], MOVE_MS);
    } else C.play(cover.bg, [{ opacity: 0 }, { opacity: 1 }], MOVE_MS * 0.75);
    if (cover.img) {
      if (pic.rect && !calm) {
        var r = cover.rest, start = 'translate(' + (pic.rect.left - r.x) + 'px,' + (pic.rect.top - r.y) + 'px) scale(' + pic.rect.width / r.w + ',' + pic.rect.height / r.h + ')';
        if (pic.hide) pic.hide.style.visibility = 'hidden';
        C.play(cover.img, [{ transform: start }, { transform: 'none' }], MOVE_MS);
      } else C.play(cover.img, [{ opacity: 0 }, { opacity: 1 }], MOVE_MS * 0.75);
    }
    C.play(cover.name, [{ opacity: 0 }, { opacity: 1 }], 260, MOVE_MS - 260);
    setTimeout(function () { C.save(link.href, l); location.href = link.href; }, MOVE_MS + 20);
    setTimeout(stay, 15000);                                 // the page change failed: give the page back
  }

  function stay() {
    if (!active) return;
    if (active.hidden) active.hidden.style.visibility = '';
    C.lift(active.cover); active = null;
  }

  function linkOf(e) { return e.target.closest && e.target.closest('a[href]'); }

  document.addEventListener('click', function (e) {
    var link = linkOf(e);
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !goesInside(link)) return;
    e.preventDefault();
    if (!active) leave(link);
  });

  /* Fetch the page while the visitor is still pointing at its link. */
  var fetched = {};
  ['pointerover', 'focusin', 'touchstart'].forEach(function (n) {
    document.addEventListener(n, function (e) {
      var link = linkOf(e);
      if (!link || !/^http/.test(link.protocol) || fetched[link.href] || !goesInside(link)) return;
      fetched[link.href] = true;
      var p = document.createElement('link');
      p.rel = 'prefetch'; p.href = link.href;
      document.head.appendChild(p);
    }, { passive: true });
  });

  window.addEventListener('pageshow', function (e) { if (e.persisted) stay(); });   // came back with the browser's Back button
})();
