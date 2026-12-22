/* Tests for js/refresh.js and js/interactions.js (auto-refresh and interaction tracking).
 * Later tasks append more refresh tests to this file.
 */
(function () {
  'use strict';
  var REASONS = ['hover', 'press', 'grace', 'typing', 'modal'];

  // ---- Property 21 ----
  // Feature: gamezone-95-dashboard, Property 21: Any active interaction reason means "interacting"
  // **Validates: Requirements 6.7, 12.1, 12.12**
  function genReasons(r) {
    var s = {};
    REASONS.forEach(function (k) { s[k] = r.bool(); });
    return s;
  }
  function expectedAny(s) {
    return REASONS.some(function (k) { return s[k] === true; });
  }
  // Drives a real tracker into the requested reason set, using a minimal event target.
  function makeTarget() {
    var t = new EventTarget();
    t.matches = function () { return true; };
    return t;
  }
  function driveTracker(s) {
    var target = makeTarget();
    var tracker = window.GZ.interactions.createInteractionTracker(target, { graceMs: 60000 });
    if (s.hover) { target.dispatchEvent(new Event('mouseenter')); }
    if (s.typing) { target.dispatchEvent(new Event('focusin')); }
    if (s.modal) { tracker.setModal(true); }
    if (s.grace) {
      // Grace starts when a press ends.
      target.dispatchEvent(new Event('pointerdown'));
      target.dispatchEvent(new Event('pointerup'));
    }
    if (s.press) {
      // A new press cancels grace, so press and grace cannot be active together.
      target.dispatchEvent(new Event('pointerdown'));
    }
    var actual = { interacting: tracker.isInteracting(), reasons: tracker.reasons() };
    tracker.destroy();
    return actual;
  }

  GZ.property('Feature: gamezone-95-dashboard, Property 21: Any active interaction reason means "interacting"',
    genReasons,
    function (s) {
      var I = window.GZ.interactions;
      // Pure helper, object form and array form.
      if (I.anyReason(s) !== expectedAny(s)) { return false; }
      if (I.anyReason(REASONS.map(function (k) { return s[k]; })) !== expectedAny(s)) { return false; }
      // Real tracker, where the reason combination is reachable (press and grace are mutually exclusive).
      if (s.press && s.grace) { return true; }
      var out = driveTracker(s);
      REASONS.forEach(function (k) {
        if (out.reasons[k] !== s[k]) { throw new Error('tracker reason ' + k + ' was ' + out.reasons[k] + ', expected ' + s[k]); }
      });
      return out.interacting === expectedAny(s) && out.interacting === I.anyReason(out.reasons);
    },
    { runs: 200 });

  // ---- Property 17 ----
  // Feature: gamezone-95-dashboard, Property 17: The refresh machine never fetches when it must not
  // **Validates: Requirements 11.2, 11.8, 11.10, 12.1, 12.5, 12.6, 13.1, 13.4, 14.7**
  // Note: a manual refresh bypasses the interaction gate in the implementation (the click is itself
  // an interaction), so manual is allowed while interacting. It is never allowed while a fetch is in
  // flight or while an update is held.
  function genRefreshEvents(r) {
    var interval = r.pick([500, 1000, 2000]);
    var events = r.array(function (rr) {
      var kind = rr.pick(['tick', 'tick', 'tick', 'interaction', 'interaction', 'modal', 'visibility',
        'manual', 'done', 'done', 'fail']);
      if (kind === 'tick') { return { kind: kind, dtMs: rr.pick([0, 250, rr.int(1, 1500)]) }; }
      if (kind === 'interaction' || kind === 'modal') { return { kind: kind, active: rr.bool() }; }
      if (kind === 'visibility') { return { kind: kind, hidden: rr.bool() }; }
      return { kind: kind };
    }, 1, 80);
    return { interval: interval, hiddenAtStart: r.bool(), events: events };
  }

  GZ.property('Feature: gamezone-95-dashboard, Property 17: The refresh machine never fetches when it must not',
    genRefreshEvents,
    function (input) {
      var R = window.GZ.refresh;
      var state = R.createInitialState(input.interval, input.hiddenAtStart);
      var clock = 0;
      var outstanding = 0;
      var userInteracting = false;
      var modal = false;
      function fail(msg, i) { throw new Error(msg + ' at event ' + i + ' ' + JSON.stringify(input.events[i])); }

      for (var i = 0; i < input.events.length; i++) {
        var e = input.events[i];
        var ev;
        clock += 100;
        if (e.kind === 'tick') { ev = { type: 'tick', dtMs: e.dtMs }; }
        else if (e.kind === 'interaction') { userInteracting = e.active; ev = { type: 'interaction', active: userInteracting || modal }; }
        else if (e.kind === 'modal') { modal = e.active; ev = { type: 'interaction', active: userInteracting || modal }; }
        else if (e.kind === 'visibility') { ev = { type: 'visibility', hidden: e.hidden, now: clock }; }
        else if (e.kind === 'manual') { ev = { type: 'manual' }; }
        else if (e.kind === 'done') { ev = { type: 'fetchDone', ok: true, result: { n: i }, now: clock }; }
        else { ev = { type: 'fetchDone', ok: false, error: 'boom', now: clock }; }

        var prev = state;
        var out = R.step(prev, ev);
        state = out.state;
        var starts = out.effects.filter(function (f) { return f.type === 'startFetch'; });
        var applies = out.effects.filter(function (f) { return f.type === 'apply'; });

        if (starts.length > 1) { fail('more than one fetch started in one step', i); }
        if (starts.length === 1) {
          if (prev.inFlight) { fail('fetch started while one was in flight', i); }
          if (ev.type === 'manual') {
            if (prev.phase === 'fetchingHeld') { fail('manual fetch while an update is held', i); }
          } else {
            if (state.remainingMs !== 0) { fail('fetch started with time remaining', i); }
            if (state.interacting) { fail('fetch started while interacting', i); }
            if (state.hidden) { fail('fetch started while document hidden', i); }
            if (prev.pendingUpdate !== null) { fail('fetch started with a held update', i); }
          }
          outstanding++;
        }
        if (ev.type === 'fetchDone' && prev.inFlight) { outstanding--; }
        if (outstanding > 1 || outstanding < 0) { fail('in-flight count was ' + outstanding, i); }
        if (state.inFlight !== (outstanding === 1)) { fail('inFlight flag disagrees with outstanding fetches', i); }
        // Results are never applied (DOM never changed) while the user is interacting.
        if (applies.length > 0 && state.interacting) { fail('update applied while interacting', i); }
        // Hidden or interacting: a non-manual event never starts a fetch (checked above); the
        // loader is tied to startFetch, so it is never shown while interacting except via manual.
        if (state.phase === 'fetching' && !state.inFlight) { fail('fetching phase without a request', i); }
      }
      return true;
    },
    { runs: 300 });})();

(function () {
  'use strict';

  // ---- Property 18 ----
  // Feature: gamezone-95-dashboard, Property 18: Pause and resume conserve the remaining time
  // **Validates: Requirements 12.2, 13.2, 13.3**
  function genPauseResume(r) {
    var interval = r.pick([500, 1000, 2000, 5000]);
    var events = r.array(function (rr) {
      var kind = rr.pick(['tick', 'tick', 'tick', 'tick', 'interaction', 'visibility', 'visibility', 'wait']);
      if (kind === 'tick') { return { kind: kind, dtMs: rr.pick([0, 250, rr.int(1, 700)]) }; }
      if (kind === 'interaction') { return { kind: kind, active: rr.bool() }; }
      if (kind === 'visibility') { return { kind: kind, hidden: rr.bool() }; }
      return { kind: kind, waitMs: rr.int(0, 2500) };
    }, 1, 80);
    return { interval: interval, hiddenAtStart: r.bool(), events: events };
  }

  GZ.property('Feature: gamezone-95-dashboard, Property 18: Pause and resume conserve the remaining time',
    genPauseResume,
    function (input) {
      var R = window.GZ.refresh;
      var interval = input.interval;
      var state = R.createInitialState(interval, input.hiddenAtStart);
      var clock = 0;
      var hidden = input.hiddenAtStart;
      var interacting = false;
      var base = interval;      // remaining at the last reset point
      var counted = 0;          // tick time delivered while counting since that point
      var lastSuccess = null;
      function fail(msg, i) { throw new Error(msg + ' at event ' + i + ' ' + JSON.stringify(input.events[i])); }
      function expected() { return Math.max(0, base - counted); }

      for (var i = 0; i < input.events.length; i++) {
        var e = input.events[i];
        var ev;
        var visibleElapsed = null;
        clock += 100;
        if (e.kind === 'tick') {
          ev = { type: 'tick', dtMs: e.dtMs };
          if (!hidden && !interacting) { counted += e.dtMs; }
        } else if (e.kind === 'wait') {
          clock += e.waitMs;
          continue;
        } else if (e.kind === 'interaction') {
          interacting = e.active;
          ev = { type: 'interaction', active: interacting };
        } else {
          hidden = e.hidden;
          ev = { type: 'visibility', hidden: hidden, now: clock };
          if (!hidden && lastSuccess !== null) {
            visibleElapsed = clock - lastSuccess;
            base = visibleElapsed < interval ? interval - visibleElapsed : 0;
            counted = 0;
          }
        }

        var before = state.remainingMs;
        var out = R.step(state, ev);
        state = out.state;
        var starts = out.effects.filter(function (f) { return f.type === 'startFetch'; });

        if (ev.type === 'tick' && (hidden || interacting) && state.remainingMs !== before) {
          fail('tick while paused or hidden changed remaining', i);
        }
        if (visibleElapsed !== null) {
          var want = visibleElapsed < interval ? interval - visibleElapsed : 0;
          if (state.remainingMs !== want) { fail('after visible remaining ' + state.remainingMs + ', expected ' + want, i); }
        } else if (state.remainingMs !== expected()) {
          fail('remaining ' + state.remainingMs + ' != interval - counted (' + expected() + ')', i);
        }

        if (starts.length === 1) {
          if (state.remainingMs !== 0) { fail('fetch started with time remaining', i); }
          // Deliver success: the cycle restarts with the full interval.
          out = R.step(state, { type: 'fetchDone', ok: true, result: { n: i }, now: clock });
          state = out.state;
          lastSuccess = clock;
          base = interval;
          counted = 0;
          if (state.remainingMs !== interval) { fail('remaining not reset after success', i); }
        } else if (state.remainingMs === 0 && !hidden && !interacting && state.phase !== 'counting') {
          fail('gate open at zero but no fetch started', i);
        }
      }
      return true;
    },
    { runs: 300 });
})();
(function () {
  'use strict';

  // ---- Property 19 ----
  // Feature: gamezone-95-dashboard, Property 19: Updates are deferred during interaction and applied afterward
  // **Validates: Requirements 12.7, 12.8, 12.9, 12.10**
  var REASONS19 = ['hover', 'press', 'grace', 'typing', 'modal'];

  function genDeferred(r) {
    var interval = r.pick([500, 1000, 2000]);
    var events = r.array(function (rr) {
      var kind = rr.pick(['tick', 'tick', 'tick', 'reason', 'reason', 'reason', 'visibility',
        'manual', 'done', 'done', 'fail']);
      if (kind === 'tick') { return { kind: kind, dtMs: rr.pick([250, rr.int(1, 1500), 1000, 2000]) }; }
      if (kind === 'reason') { return { kind: kind, reason: rr.pick(REASONS19), active: rr.bool() }; }
      if (kind === 'visibility') { return { kind: kind, hidden: rr.bool() }; }
      return { kind: kind };
    }, 1, 100);
    return { interval: interval, events: events };
  }

  GZ.property('Feature: gamezone-95-dashboard, Property 19: Updates are deferred during interaction and applied afterward',
    genDeferred,
    function (input) {
      var R = window.GZ.refresh;
      var state = R.createInitialState(input.interval, false);
      var reasons = {};
      var clock = 0;
      var displayed = { n: 'initial' };
      var held = null;          // model of the stored update
      function anyActive() { return REASONS19.some(function (k) { return reasons[k] === true; }); }
      function fail(msg, i) { throw new Error(msg + ' at event ' + i + ' ' + JSON.stringify(input.events[i])); }

      for (var i = 0; i < input.events.length; i++) {
        var e = input.events[i];
        var ev;
        var wasInteracting = anyActive();
        clock += 100;
        if (e.kind === 'tick') { ev = { type: 'tick', dtMs: e.dtMs }; }
        else if (e.kind === 'reason') {
          reasons[e.reason] = e.active;
          // Only deliver an interaction event when the combined flag changes.
          if (anyActive() === wasInteracting) { continue; }
          ev = { type: 'interaction', active: anyActive() };
        }
        else if (e.kind === 'visibility') { ev = { type: 'visibility', hidden: e.hidden, now: clock }; }
        else if (e.kind === 'manual') { ev = { type: 'manual' }; }
        else if (e.kind === 'done') { ev = { type: 'fetchDone', ok: true, result: { n: i }, now: clock }; }
        else { ev = { type: 'fetchDone', ok: false, error: 'boom', now: clock }; }

        var prev = state;
        var out = R.step(prev, ev);
        state = out.state;
        var applies = out.effects.filter(function (f) { return f.type === 'apply'; });
        var interacting = anyActive();

        if (applies.length > 1) { fail('more than one apply in one step', i); }
        // 12.7: an apply never happens while any reason is active.
        if (applies.length === 1 && interacting) { fail('apply while interacting', i); }

        var successDone = ev.type === 'fetchDone' && ev.ok && prev.inFlight;
        if (successDone && interacting) {
          // 12.8: stored, not applied.
          if (applies.length !== 0) { fail('result applied during interaction', i); }
          if (state.pendingUpdate !== ev.result) { fail('result not stored as pendingUpdate', i); }
          held = ev.result;
        } else if (successDone && !interacting) {
          if (applies.length !== 1 || applies[0].result !== ev.result) { fail('result not applied immediately when idle', i); }
          if (held !== null) { fail('fetch completed while an update was held', i); }
        } else if (ev.type === 'interaction' && !ev.active && held !== null) {
          // 12.9 / 12.10: applied exactly once when the last reason clears.
          if (applies.length !== 1 || applies[0].result !== held) { fail('held update not applied exactly once on clear', i); }
          if (state.pendingUpdate !== null) { fail('pendingUpdate not cleared after apply', i); }
          held = null;
        } else if (applies.length !== 0) {
          fail('unexpected apply', i);
        }

        // Displayed data changes only through apply effects.
        applies.forEach(function (a) { displayed = a.result; });
        if (held !== null) {
          if (state.pendingUpdate !== held) { fail('held update changed while interacting', i); }
          if (!interacting) { fail('update still held with no active reason', i); }
        } else if (state.pendingUpdate !== null) {
          fail('pendingUpdate set without a held update', i);
        }
        if (state.interacting !== interacting) { fail('machine interaction flag out of step', i); }
      }
      return displayed !== undefined;
    },
    { runs: 300 });
})();
(function () {
  'use strict';

  // ---- Property 20 ----
  // Feature: gamezone-95-dashboard, Property 20: A failed refresh keeps the displayed data and resets the cycle
  // **Validates: Requirements 11.9**
  function genFailure(r) {
    return {
      interval: r.pick([500, 1000, 2000, 5000]),
      initial: r.int(0, 1000),
      successFirst: r.bool(),
      preTicks: r.array(function (rr) { return rr.int(0, 700); }, 0, 5),
      manual: r.bool(),
      interactDuring: r.bool(),
      error: r.pick(['boom', 'timeout', 'HTTP 500', 0, '', null, undefined, { code: 1 }])
    };
  }

  GZ.property('Feature: gamezone-95-dashboard, Property 20: A failed refresh keeps the displayed data and resets the cycle',
    genFailure,
    function (input) {
      var R = window.GZ.refresh;
      var state = R.createInitialState(input.interval, false);
      var displayed = { n: input.initial };
      var clock = 0;
      var out;

      function run(ev) {
        out = R.step(state, ev);
        state = out.state;
        out.effects.forEach(function (f) { if (f.type === 'apply') { displayed = f.result; } });
        return out.effects;
      }
      function startFetch() {
        var fx;
        if (input.manual) { fx = run({ type: 'manual' }); }
        else { fx = run({ type: 'tick', dtMs: input.interval }); }
        if (!fx.some(function (f) { return f.type === 'startFetch'; })) { throw new Error('fetch did not start'); }
      }

      if (input.successFirst) {
        startFetch();
        clock += 100;
        run({ type: 'fetchDone', ok: true, result: { n: input.initial + 1 }, now: clock });
        if (state.remainingMs !== input.interval) { throw new Error('success did not reset the cycle'); }
      }
      input.preTicks.forEach(function (dt) { run({ type: 'tick', dtMs: Math.min(dt, state.remainingMs - 1) }); });
      startFetch();
      if (input.interactDuring) { run({ type: 'interaction', active: true }); }

      var before = displayed;
      var pendingBefore = state.pendingUpdate;
      clock += 100;
      var fx = run({ type: 'fetchDone', ok: false, error: input.error, now: clock });

      if (displayed !== before) { return false; }
      if (fx.some(function (f) { return f.type === 'apply'; })) { return false; }
      if (fx.filter(function (f) { return f.type === 'error'; }).length !== 1) { return false; }
      if (state.remainingMs !== input.interval) { return false; }
      if (state.inFlight || state.pendingUpdate !== pendingBefore) { return false; }
      if (state.phase === 'fetching' || state.phase === 'fetchingHeld') { return false; }
      return true;
    },
    { runs: 200 });
})();
