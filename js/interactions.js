/*
 * Interaction tracker. Reasons: hover, press, grace, typing, modal.
 * The app is "interacting" when any reason is active.
 */
(function () {
  'use strict';
  window.GZ = window.GZ || {};

  var REASONS = ['hover', 'press', 'grace', 'typing', 'modal'];
  var SEARCH_SELECTOR = 'input[type="search"], input[type="text"], [data-role="search"], #search, #search-input';
  var CONTROL_SELECTOR = 'select, [data-filter], [data-sort], [data-role="filter"], [data-role="sort"]';
  var TOUCH_MOUSE_SUPPRESS_MS = 1000;

  // Pure helper: true when any reason is active. Accepts an object of booleans or an array of booleans.
  function anyReason(reasons) {
    if (!reasons) return false;
    if (Array.isArray(reasons)) {
      return reasons.some(function (v) { return !!v; });
    }
    return Object.keys(reasons).some(function (k) { return !!reasons[k]; });
  }

  function matches(el, selector) {
    return !!(el && el.matches && el.matches(selector));
  }

  function createInteractionTracker(target, options) {
    options = options || {};
    var cfg = (window.GZ && window.GZ.CONFIG) || {};
    var graceMs = typeof options.graceMs === 'number'
      ? options.graceMs
      : (typeof cfg.INTERACTION_GRACE_MS === 'number' ? cfg.INTERACTION_GRACE_MS : 3000);
    var onChange = typeof options.onChange === 'function' ? options.onChange : function () {};

    var state = { hover: false, press: false, grace: false, typing: false, modal: false };
    var graceTimer = null;
    var lastTouchAt = -Infinity;
    var destroyed = false;
    var controller = new AbortController();
    var signal = controller.signal;

    function now() { return Date.now(); }

    function current() { return anyReason(state); }

    // Apply a change to state, and notify when the combined flag flips.
    function update(mutator) {
      if (destroyed) return;
      var before = current();
      mutator();
      var after = current();
      if (before !== after) {
        try { onChange(after, snapshot()); } catch (e) { /* listener errors must not break tracking */ }
      }
    }

    function snapshot() {
      var copy = {};
      REASONS.forEach(function (r) { copy[r] = state[r]; });
      return copy;
    }

    function clearGrace() {
      if (graceTimer !== null) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }
    }

    function startGrace() {
      clearGrace();
      state.grace = true;
      graceTimer = setTimeout(function () {
        graceTimer = null;
        update(function () { state.grace = false; });
      }, graceMs);
    }

    function pressStart(e) {
      update(function () {
        clearGrace();
        state.grace = false;
        state.press = true;
      });
    }

    function pressEnd() {
      update(function () {
        if (state.press) {
          state.press = false;
          startGrace();
        }
      });
    }

    function isTouchPointer(e) {
      return e && e.pointerType === 'touch';
    }

    function onTouchStart() {
      lastTouchAt = now();
      pressStart();
    }

    function onTouchEnd() {
      lastTouchAt = now();
      pressEnd();
    }

    function onMouseEnter() {
      // Touch can synthesize mouse events; ignore hover shortly after touch input.
      if (now() - lastTouchAt < TOUCH_MOUSE_SUPPRESS_MS) return;
      update(function () { state.hover = true; });
    }

    function onMouseLeave() {
      update(function () { state.hover = false; });
    }

    function onPointerDown(e) {
      if (isTouchPointer(e)) lastTouchAt = now();
      pressStart(e);
    }

    function onPointerUp(e) {
      if (isTouchPointer(e)) lastTouchAt = now();
      pressEnd();
    }

    function onFocusIn(e) {
      var el = e.target;
      if (matches(el, CONTROL_SELECTOR) || matches(el, SEARCH_SELECTOR)) {
        update(function () { state.typing = true; });
      }
    }

    function onFocusOut(e) {
      var el = e.target;
      if (matches(el, CONTROL_SELECTOR) || matches(el, SEARCH_SELECTOR)) {
        update(function () { state.typing = false; });
      }
    }

    function onInput(e) {
      if (matches(e.target, SEARCH_SELECTOR)) {
        update(function () { state.typing = true; });
      }
    }

    var opts = { signal: signal };
    var passive = { signal: signal, passive: true };
    target.addEventListener('mouseenter', onMouseEnter, opts);
    target.addEventListener('mouseleave', onMouseLeave, opts);
    target.addEventListener('pointerdown', onPointerDown, opts);
    target.addEventListener('pointerup', onPointerUp, opts);
    target.addEventListener('pointercancel', onPointerUp, opts);
    target.addEventListener('touchstart', onTouchStart, passive);
    target.addEventListener('touchend', onTouchEnd, passive);
    target.addEventListener('focusin', onFocusIn, opts);
    target.addEventListener('focusout', onFocusOut, opts);
    target.addEventListener('input', onInput, opts);

    return {
      isInteracting: function () { return current(); },
      reasons: snapshot,
      setModal: function (open) {
        update(function () { state.modal = !!open; });
      },
      destroy: function () {
        if (destroyed) return;
        controller.abort();
        clearGrace();
        destroyed = true;
        state.hover = state.press = state.grace = state.typing = state.modal = false;
      }
    };
  }

  window.GZ.interactions = {
    REASONS: REASONS,
    anyReason: anyReason,
    createInteractionTracker: createInteractionTracker
  };
})();
