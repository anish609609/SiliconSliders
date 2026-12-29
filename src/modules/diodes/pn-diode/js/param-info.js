/**
 * param-info.js - Self-Contained Parameter Info Modal for PN Junction Diode
 * Completely independent inside pn-diode (zero shared modal dependencies).
 * Provides circular (i) glyphs, frosted-blur parameter reference dialog,
 * Escape / backdrop dismissal, and "Dive Deep into Theory" section deep-linking.
 */
(function (root) {
  'use strict';

  var INFO_SVG =
    '<svg class="diode-info-glyph" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<line x1="7" y1="6.2" x2="7" y2="11"></line>' +
      '<circle cx="7" cy="3.2" r="1.1" fill="currentColor" stroke="none"></circle>' +
    '</svg>';

  var registry = {};
  var onDiveDeepHandler = null;
  var backdropEl = null;
  var titleEl = null;
  var paramEl = null;
  var formulaEl = null;
  var mechEl = null;
  var tradeoffEl = null;
  var tradeoffWrapEl = null;
  var diveBtnEl = null;
  var activeId = null;
  var activeTrigger = null;
  var boundKeyListener = false;

  function ensureModalDom() {
    if (backdropEl || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
      return;
    }

    backdropEl = document.createElement('div');
    backdropEl.id = 'diode-param-info-modal';
    backdropEl.className = 'diode-param-modal-backdrop';
    backdropEl.setAttribute('role', 'dialog');
    backdropEl.setAttribute('aria-modal', 'true');
    backdropEl.setAttribute('aria-hidden', 'true');
    backdropEl.setAttribute('aria-labelledby', 'diode-param-modal-title');

    backdropEl.innerHTML =
      '<div class="diode-param-modal-dialog">' +
        '<div class="diode-param-modal-header">' +
          '<div class="diode-param-modal-title-wrap">' +
            '<span class="diode-param-modal-badge">' + INFO_SVG + '</span>' +
            '<h3 class="diode-param-modal-title" id="diode-param-modal-title"></h3>' +
          '</div>' +
          '<button type="button" class="diode-param-modal-close" aria-label="Close dialog">&times;</button>' +
        '</div>' +
        '<div class="diode-param-modal-body">' +
          '<div>' +
            '<span class="diode-param-section-lbl lbl-param">Parameter / Operating Range</span>' +
            '<p class="diode-param-subtitle" id="diode-param-modal-param"></p>' +
          '</div>' +
          '<div>' +
            '<span class="diode-param-section-lbl lbl-formula">Governing Relation / Equation</span>' +
            '<div class="diode-param-formula-box" id="diode-param-modal-formula"></div>' +
          '</div>' +
          '<div>' +
            '<span class="diode-param-section-lbl lbl-mech">Physical Effects</span>' +
            '<div class="diode-param-mech-list" id="diode-param-modal-mech"></div>' +
          '</div>' +
          '<div id="diode-param-modal-tradeoff-wrap">' +
            '<span class="diode-param-section-lbl lbl-tradeoff">Device Engineering Trade-Offs</span>' +
            '<p class="diode-param-tradeoff-box" id="diode-param-modal-tradeoff"></p>' +
          '</div>' +
        '</div>' +
        '<div class="diode-param-modal-footer">' +
          '<button type="button" class="diode-param-btn-theory" id="diode-param-btn-theory" title="Switch to Theory tab and jump to matching section">' +
            '<span>Dive Deep into Theory</span>' +
          '</button>' +
          '<button type="button" class="diode-param-btn-gotit" id="diode-param-btn-gotit">Got It</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(backdropEl);

    titleEl = backdropEl.querySelector('#diode-param-modal-title');
    paramEl = backdropEl.querySelector('#diode-param-modal-param');
    formulaEl = backdropEl.querySelector('#diode-param-modal-formula');
    mechEl = backdropEl.querySelector('#diode-param-modal-mech');
    tradeoffEl = backdropEl.querySelector('#diode-param-modal-tradeoff');
    tradeoffWrapEl = backdropEl.querySelector('#diode-param-modal-tradeoff-wrap');
    diveBtnEl = backdropEl.querySelector('#diode-param-btn-theory');

    var dialogEl = backdropEl.querySelector('.diode-param-modal-dialog');
    if (dialogEl) {
      dialogEl.addEventListener('click', function (e) {
        e.stopPropagation();
      });
    }

    backdropEl.addEventListener('click', function () {
      close();
    });

    var closeBtn = backdropEl.querySelector('.diode-param-modal-close');
    if (closeBtn) closeBtn.addEventListener('click', close);

    var gotItBtn = backdropEl.querySelector('#diode-param-btn-gotit');
    if (gotItBtn) gotItBtn.addEventListener('click', close);

    if (diveBtnEl) {
      diveBtnEl.addEventListener('click', function () {
        var id = activeId;
        var entry = id ? registry[id] : null;
        close();
        if (typeof onDiveDeepHandler === 'function' && entry) {
          onDiveDeepHandler(id, entry);
          return;
        }
        if (entry && entry.theorySection && typeof root.setViewMode === 'function') {
          root.setViewMode('theory');
          setTimeout(function () {
            var el = document.getElementById(entry.theorySection);
            if (!el) return;
            if (typeof el.scrollIntoView === 'function') {
              el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            if (el.classList) {
              el.classList.remove('section-highlight-pulse');
              void el.offsetWidth;
              el.classList.add('section-highlight-pulse');
              setTimeout(function () {
                el.classList.remove('section-highlight-pulse');
              }, 1600);
            }
          }, 60);
        }
      });
    }
  }

  function bindGlobalEsc() {
    if (boundKeyListener || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    boundKeyListener = true;
    window.addEventListener('keydown', function (e) {
      if ((e.key === 'Escape' || e.code === 'Escape') && backdropEl && backdropEl.classList.contains('open')) {
        close();
      }
    });
  }

  function renderEntry(entry) {
    ensureModalDom();
    if (!backdropEl) return;

    if (titleEl) titleEl.innerHTML = entry.title || '';
    if (paramEl) paramEl.innerHTML = entry.param || '';
    if (formulaEl) formulaEl.innerHTML = entry.formula || '';

    if (mechEl) {
      var html = '';
      if (entry.increase) {
        html +=
          '<div class="diode-param-mech-item">' +
            '<span class="diode-param-mech-dir dir-up">↑ Increase</span>' +
            '<span>' + entry.increase + '</span>' +
          '</div>';
      }
      if (entry.decrease) {
        html +=
          '<div class="diode-param-mech-item">' +
            '<span class="diode-param-mech-dir dir-down">↓ Decrease</span>' +
            '<span>' + entry.decrease + '</span>' +
          '</div>';
      }
      if (!html && entry.explanation) {
        html = '<div class="diode-param-mech-item"><span>' + entry.explanation + '</span></div>';
      }
      mechEl.innerHTML = html;
    }

    if (tradeoffWrapEl && tradeoffEl) {
      if (entry.tradeoff) {
        tradeoffWrapEl.style.display = '';
        tradeoffEl.innerHTML = entry.tradeoff;
      } else {
        tradeoffWrapEl.style.display = 'none';
      }
    }

    if (diveBtnEl) {
      diveBtnEl.style.display = (entry.theorySection || typeof onDiveDeepHandler === 'function') ? '' : 'none';
    }
  }

  function open(id, triggerEl) {
    var entry = registry[id];
    if (!entry) return;

    if (activeId === id && backdropEl && backdropEl.classList.contains('open')) {
      close();
      return;
    }

    if (activeTrigger && activeTrigger !== triggerEl) {
      if (activeTrigger.classList) activeTrigger.classList.remove('active');
      if (typeof activeTrigger.setAttribute === 'function') activeTrigger.setAttribute('aria-expanded', 'false');
    }

    ensureModalDom();
    bindGlobalEsc();

    activeId = id;
    activeTrigger = triggerEl || null;
    if (activeTrigger) {
      if (activeTrigger.classList) activeTrigger.classList.add('active');
      if (typeof activeTrigger.setAttribute === 'function') activeTrigger.setAttribute('aria-expanded', 'true');
    }

    renderEntry(entry);
    if (backdropEl) {
      backdropEl.classList.add('open');
      backdropEl.setAttribute('aria-hidden', 'false');
    }
  }

  function close() {
    activeId = null;
    if (activeTrigger) {
      if (activeTrigger.classList) activeTrigger.classList.remove('active');
      if (typeof activeTrigger.setAttribute === 'function') activeTrigger.setAttribute('aria-expanded', 'false');
      activeTrigger = null;
    }
    if (backdropEl) {
      backdropEl.classList.remove('open');
      backdropEl.setAttribute('aria-hidden', 'true');
    }
  }

  function attachAll(container) {
    if (typeof document === 'undefined') return;
    bindGlobalEsc();
    var scope = container || document;
    if (!scope || typeof scope.querySelectorAll !== 'function') return;

    scope.querySelectorAll('[data-diode-info]').forEach(function (btn) {
      if (!btn.innerHTML.trim() || btn.innerHTML.trim() === 'ⓘ') {
        btn.innerHTML = INFO_SVG;
      }
      if (btn.dataset && btn.dataset.diodeInfoBound === '1') return;
      if (btn.dataset) btn.dataset.diodeInfoBound = '1';
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var key = btn.dataset ? btn.dataset.diodeInfo : btn.getAttribute('data-diode-info');
        open(key, btn);
      });
    });
  }

  function register(entries, options) {
    if (!entries || typeof entries !== 'object') return;
    Object.keys(entries).forEach(function (k) {
      registry[k] = entries[k];
    });
    if (options && typeof options.onDiveDeep === 'function') {
      onDiveDeepHandler = options.onDiveDeep;
    }
    if (!options || options.autoAttach !== false) {
      attachAll(typeof document !== 'undefined' ? document : null);
    }
  }

  var api = {
    INFO_SVG: INFO_SVG,
    register: register,
    attachAll: attachAll,
    open: open,
    close: close
  };

  root.DiodeParamInfo = api;
})(typeof window !== 'undefined' ? window : globalThis);
