/* GAMEZONE_95 retro loader (Requirements 14.1, 14.2, 14.4-14.9).
 * Classic script. Attaches window.GZ.loader = { createLoader, STAGES, renderSkeletons, clearSkeletons }.
 *
 * createLoader(container, options) -> { stage(name), show({background}), hide(), error(msg, onRetry) }
 *   container: the .loader element (role=status, aria-live=polite) from index.html.
 *   options.isInteracting: function returning true while the user is interacting; background
 *     refreshes are not shown during that time (14.8).
 * The panel is inline (no overlay, no scroll lock), so the header stays visible and the page scrolls. */
(function () {
  'use strict';

  window.GZ = window.GZ || {};

  var STAGES = {
    'connect':        { message: 'CONNECTING TO GAME DATABASE...', progress: 10 },
    'fetch-upcoming': { message: 'FETCHING UPCOMING RELEASES...',  progress: 40 },
    'update-sales':   { message: 'UPDATING GAME SALES...',         progress: 70 },
    'done':           { message: 'DATABASE SYNCHRONIZED.',         progress: 100 },
    'error':          { message: 'DATABASE CONNECTION FAILED.',    progress: 100 }
  };

  var STYLE_ID = 'gz-loader-style';

  /* Stage-driven bar fill: replaces the endless CSS animation with a real progress width. */
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent =
      '.loader.is-staged .loader-bar::after{animation:none;width:var(--loader-progress,0%);transition:width .3s steps(6,end);}' +
      '.loader.is-error{border-color:var(--danger,#f33);}' +
      '.loader.is-error .loader-message{color:var(--danger,#f33);}' +
      '@media (prefers-reduced-motion: reduce){.loader.is-staged .loader-bar::after{transition:none;}}';
    (document.head || document.documentElement).appendChild(s);
  }

  function createLoader(container, options) {
    options = options || {};
    var isInteracting = typeof options.isInteracting === 'function' ? options.isInteracting : function () { return false; };
    var bar = container.querySelector('.loader-bar');
    var message = container.querySelector('.loader-message');
    var retryBtn = container.querySelector('.loader-retry');
    var retryHandler = null;
    var hideTimer = null;
    var suppressed = false; // true when a background refresh is hidden because the user is interacting

    injectStyle();
    container.classList.add('is-staged');

    function clearHideTimer() {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    }

    function setRetry(handler) {
      if (!retryBtn && handler) {
        retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn loader-retry';
        container.appendChild(retryBtn);
      }
      if (!retryBtn) return;
      if (retryHandler) retryBtn.removeEventListener('click', retryHandler);
      retryHandler = null;
      if (handler) {
        retryBtn.textContent = 'RETRY';
        retryHandler = function () { handler(); };
        retryBtn.addEventListener('click', retryHandler);
        retryBtn.hidden = false;
      } else {
        retryBtn.hidden = true;
      }
    }

    function setStage(name, text) {
      var st = STAGES[name];
      if (!st) return;
      container.setAttribute('data-stage', name);
      container.style.setProperty('--loader-progress', st.progress + '%');
      if (bar) {
        bar.setAttribute('data-progress', String(st.progress));
      }
      if (message) message.textContent = text || st.message;
    }

    function show(opts) {
      clearHideTimer();
      var background = !!(opts && opts.background);
      if (background && isInteracting()) {
        suppressed = true;
        return false;
      }
      suppressed = false;
      container.classList.remove('is-error');
      setRetry(null);
      container.hidden = false;
      container.setAttribute('aria-busy', 'true');
      setStage('connect');
      return true;
    }

    function hide() {
      clearHideTimer();
      suppressed = false;
      container.hidden = true;
      container.removeAttribute('aria-busy');
      container.classList.remove('is-error');
      setRetry(null);
    }

    return {
      /* Move to a stage. Ignored while a background refresh is suppressed. 'done' shows the
       * synchronized message briefly, then hides. */
      stage: function (name) {
        if (!STAGES[name] || suppressed) return;
        if (container.hidden) { container.hidden = false; container.setAttribute('aria-busy', 'true'); }
        clearHideTimer();
        setRetry(null);
        container.classList.toggle('is-error', name === 'error');
        setStage(name);
        if (name === 'done') {
          container.removeAttribute('aria-busy');
          hideTimer = setTimeout(hide, 800);
        }
      },
      show: show,
      hide: hide,
      /* Error state with a RETRY button. Always shown, even for background refreshes, because the
       * failure needs the user's attention. */
      error: function (msg, onRetry) {
        clearHideTimer();
        suppressed = false;
        container.hidden = false;
        container.removeAttribute('aria-busy');
        container.classList.add('is-error');
        setStage('error', msg ? String(msg) : undefined);
        setRetry(typeof onRetry === 'function' ? onRetry : null);
      },
      isSuppressed: function () { return suppressed; }
    };
  }

  /* Skeleton placeholder cards for the first load (14.5). Uses GZ.games.renderSkeletons when it exists. */
  function renderSkeletons(grid, count) {
    if (!grid) return;
    var g = window.GZ.games;
    if (g && typeof g.renderSkeletons === 'function') { g.renderSkeletons(grid, count); return; }
    var n = count > 0 ? count : 6;
    grid.innerHTML = '';
    for (var i = 0; i < n; i++) {
      var card = document.createElement('div');
      card.className = 'skeleton-card';
      card.setAttribute('aria-hidden', 'true');
      grid.appendChild(card);
    }
  }

  function clearSkeletons(grid) {
    if (!grid) return;
    var cards = grid.querySelectorAll('.skeleton-card');
    for (var i = 0; i < cards.length; i++) cards[i].parentNode.removeChild(cards[i]);
  }

  window.GZ.loader = {
    STAGES: STAGES,
    createLoader: createLoader,
    renderSkeletons: renderSkeletons,
    clearSkeletons: clearSkeletons
  };
})();
