/*
 * Refresh manager (GZ.refresh).
 *
 * Two layers:
 *   1. step(state, event)  - PURE state machine. No timers, no DOM, no clock.
 *      It returns { state, effects }. Effects are plain descriptions of side
 *      effects ({type:'startFetch'}, {type:'apply', result}, {type:'error', error})
 *      that the caller performs. Tests can drive it directly.
 *   2. createRefreshManager(opts) - thin shell: a 250 ms ticker, the
 *      visibilitychange listener, and the doRefresh() call. Every dependency
 *      (clock, timers, document, doRefresh, isInteracting) is injectable, so
 *      tests can run it with a fake clock and a fake doRefresh.
 *
 * State:
 *   phase          'counting' | 'paused' | 'fetching' | 'fetchingHeld'
 *     counting     countdown runs
 *     paused       tab hidden or user interacting; countdown frozen (holds at 0)
 *     fetching     a request is in flight (inFlight === true)
 *     fetchingHeld request finished during interaction; result waits in
 *                  pendingUpdate and is applied once interaction ends
 *   remainingMs    time until the next refresh
 *   inFlight       true while doRefresh() is pending (guards against a second fetch)
 *   pendingUpdate  result stored while interacting, else null
 *   lastSuccessAt  clock time of the last successful refresh, or null
 *   hidden         document is hidden
 *   interacting    an interaction reason is active
 *   intervalMs     refresh interval
 *   lastError      error of the most recent failed refresh, or null
 *
 * Events:
 *   {type:'tick', dtMs}              ticker delivered dtMs of running time
 *   {type:'interaction', active}     interaction began (true) or ended (false)
 *   {type:'visibility', hidden, now} Page Visibility change
 *   {type:'manual'}                  user asked for a refresh now
 *   {type:'fetchDone', ok, result, error, now}  doRefresh settled
 */
(function () {
  'use strict';
  window.GZ = window.GZ || {};

  var TICK_MS = 250;

  function getDefaultInterval() {
    var cfg = window.GZ && window.GZ.CONFIG;
    return cfg && typeof cfg.REFRESH_INTERVAL_MS === 'number' ? cfg.REFRESH_INTERVAL_MS : 120000;
  }

  function createInitialState(intervalMs, hidden) {
    return {
      phase: hidden ? 'paused' : 'counting',
      remainingMs: intervalMs,
      inFlight: false,
      pendingUpdate: null,
      lastSuccessAt: null,
      hidden: !!hidden,
      interacting: false,
      intervalMs: intervalMs,
      lastError: null
    };
  }

  function copy(state) {
    var out = {};
    for (var k in state) {
      if (Object.prototype.hasOwnProperty.call(state, k)) out[k] = state[k];
    }
    return out;
  }

  // Phase for a state that is not fetching and not holding a pending update.
  function idlePhase(s) {
    return (s.hidden || s.interacting) ? 'paused' : 'counting';
  }

  // Starts a fetch when every gate is open: countdown at zero, document
  // visible, no interaction, nothing in flight and no held update.
  // Mutates the (already copied) state and pushes the effect.
  function maybeStartFetch(s, effects) {
    if (s.phase === 'counting' && s.remainingMs <= 0 && !s.inFlight &&
        !s.hidden && !s.interacting && s.pendingUpdate === null) {
      s.phase = 'fetching';
      s.inFlight = true;
      effects.push({ type: 'startFetch' });
    }
  }

  function step(state, event) {
    var s = copy(state);
    var effects = [];

    switch (event && event.type) {
      case 'tick':
        // Only the 'counting' phase decrements. Paused, hidden, fetching and
        // held states ignore ticks (the next interval starts after the fetch ends).
        if (s.phase === 'counting' && event.dtMs > 0) {
          s.remainingMs = Math.max(0, s.remainingMs - event.dtMs);
        }
        maybeStartFetch(s, effects);
        break;

      case 'interaction':
        s.interacting = !!event.active;
        if (s.phase === 'fetchingHeld') {
          if (!s.interacting) {
            // Interaction ended: apply the stored update exactly once and
            // start a fresh full interval.
            effects.push({ type: 'apply', result: s.pendingUpdate });
            s.pendingUpdate = null;
            s.remainingMs = s.intervalMs;
            s.phase = idlePhase(s);
          }
        } else if (s.phase !== 'fetching') {
          s.phase = idlePhase(s);
          // A countdown that already sat at zero fires as soon as interaction ends.
          maybeStartFetch(s, effects);
        }
        break;

      case 'visibility':
        s.hidden = !!event.hidden;
        if (s.phase === 'fetching' || s.phase === 'fetchingHeld') break;
        s.phase = idlePhase(s);
        if (!s.hidden && s.lastSuccessAt !== null) {
          // Back on screen: compare against the last successful refresh.
          var elapsed = Math.max(0, event.now - s.lastSuccessAt);
          s.remainingMs = elapsed >= s.intervalMs ? 0 : s.intervalMs - elapsed;
        }
        // Normal gate applies, so an active interaction still postpones the fetch.
        maybeStartFetch(s, effects);
        break;

      case 'manual':
        // Manual refresh skips the countdown but never a request in flight
        // (and never overwrites a held update). It is a user click, so the
        // interaction gate does not apply; the result still goes through
        // the pending-update gate when it arrives.
        if (!s.inFlight && s.phase !== 'fetchingHeld') {
          s.phase = 'fetching';
          s.inFlight = true;
          effects.push({ type: 'startFetch' });
        }
        break;

      case 'fetchDone':
        if (!s.inFlight) break; // stale or duplicate completion
        s.inFlight = false;
        if (event.ok) {
          s.lastSuccessAt = event.now;
          s.lastError = null;
          if (s.interacting) {
            // Never touch the DOM under the user's pointer: hold the result.
            s.pendingUpdate = event.result;
            s.phase = 'fetchingHeld';
          } else {
            effects.push({ type: 'apply', result: event.result });
            s.remainingMs = s.intervalMs;
            s.phase = idlePhase(s);
          }
        } else {
          // Failure: keep displayed data, report the error, retry next interval.
          s.lastError = event.error === undefined ? true : event.error;
          effects.push({ type: 'error', error: s.lastError });
          s.remainingMs = s.intervalMs;
          s.phase = idlePhase(s);
        }
        break;

      default:
        break;
    }

    return { state: s, effects: effects };
  }

  function createRefreshManager(options) {
    options = options || {};
    var intervalMs = typeof options.intervalMs === 'number' ? options.intervalMs : getDefaultInterval();
    var doRefresh = options.doRefresh;
    var isInteracting = typeof options.isInteracting === 'function' ? options.isInteracting : function () { return false; };
    var onTick = typeof options.onTick === 'function' ? options.onTick : function () {};
    var onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : function () {};
    var onApply = typeof options.onApply === 'function' ? options.onApply : function () {};
    var onError = typeof options.onError === 'function' ? options.onError : function () {};
    var now = typeof options.now === 'function' ? options.now : Date.now;
    var setIntervalFn = options.setInterval || function (fn, ms) { return window.setInterval(fn, ms); };
    var clearIntervalFn = options.clearInterval || function (id) { window.clearInterval(id); };
    var doc = options.document !== undefined ? options.document : (typeof document !== 'undefined' ? document : null);

    var state = createInitialState(intervalMs, !!(doc && doc.hidden));
    var timerId = null;
    var lastTickAt = 0;
    var running = false;
    var generation = 0; // invalidates fetch results that settle after stop()
    var visibilityController = null;

    function dispatch(event) {
      var result = step(state, event);
      var changed = result.state.phase !== state.phase ||
        result.state.remainingMs !== state.remainingMs ||
        result.state.inFlight !== state.inFlight ||
        result.state.pendingUpdate !== state.pendingUpdate ||
        result.state.hidden !== state.hidden ||
        result.state.interacting !== state.interacting ||
        result.state.lastError !== state.lastError;
      state = result.state;
      for (var i = 0; i < result.effects.length; i++) runEffect(result.effects[i]);
      if (changed) onStateChange(copy(state));
    }

    function runEffect(effect) {
      if (effect.type === 'apply') {
        onApply(effect.result);
      } else if (effect.type === 'error') {
        onError(effect.error);
      } else if (effect.type === 'startFetch') {
        var gen = generation;
        var promise;
        try {
          promise = Promise.resolve(doRefresh());
        } catch (err) {
          promise = Promise.reject(err);
        }
        promise.then(function (res) {
          if (gen === generation) dispatch({ type: 'fetchDone', ok: true, result: res, now: now() });
        }, function (err) {
          if (gen === generation) dispatch({ type: 'fetchDone', ok: false, error: err, now: now() });
        });
      }
    }

    // Keep the machine's interaction flag in step with isInteracting().
    function syncInteraction() {
      var active = !!isInteracting();
      if (active !== state.interacting) dispatch({ type: 'interaction', active: active });
    }

    // Advance by an explicit duration (used by the ticker and by tests).
    function tick(dtMs) {
      if (!running) return;
      syncInteraction();
      dispatch({ type: 'tick', dtMs: dtMs });
      onTick(copy(state));
    }

    function onTimer() {
      var t = now();
      var dt = Math.max(0, t - lastTickAt);
      lastTickAt = t;
      tick(dt);
    }

    function onVisibilityChange() {
      if (!running || !doc) return;
      dispatch({ type: 'visibility', hidden: !!doc.hidden, now: now() });
      onTick(copy(state));
    }

    function start() {
      if (running) return;
      running = true;
      state = createInitialState(intervalMs, !!(doc && doc.hidden));
      lastTickAt = now();
      timerId = setIntervalFn(onTimer, TICK_MS);
      if (doc && typeof AbortController !== 'undefined') {
        // One AbortController removes the listener in stop().
        visibilityController = new AbortController();
        doc.addEventListener('visibilitychange', onVisibilityChange, { signal: visibilityController.signal });
      }
      onStateChange(copy(state));
      onTick(copy(state));
    }

    function stop() {
      running = false;
      generation++; // late fetch results are ignored
      if (timerId !== null) {
        clearIntervalFn(timerId);
        timerId = null;
      }
      if (visibilityController) {
        visibilityController.abort();
        visibilityController = null;
      }
    }

    function refreshNow() {
      if (!running) return;
      syncInteraction();
      dispatch({ type: 'manual' });
      onTick(copy(state));
    }

    // Call when the interaction tracker changes (its onChange hook).
    function notifyInteractionChange() {
      if (!running) return;
      syncInteraction();
      onTick(copy(state));
    }

    function setInteracting(active) {
      if (!running) return;
      if (!!active !== state.interacting) dispatch({ type: 'interaction', active: !!active });
      onTick(copy(state));
    }

    return {
      start: start,
      stop: stop,
      refreshNow: refreshNow,
      getState: function () { return copy(state); },
      notifyInteractionChange: notifyInteractionChange,
      setInteracting: setInteracting,
      tick: tick
    };
  }

  window.GZ.refresh = {
    TICK_MS: TICK_MS,
    createInitialState: createInitialState,
    step: step,
    createRefreshManager: createRefreshManager
  };
})();
