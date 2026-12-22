/*
 * Tests for js/api.js. Loaded by tests.html after test-runner.js and api.js.
 */
(function () {
  'use strict';

  // Feature: gamezone-95-dashboard, Property 14: Concurrent identical requests share one call
  // **Validates: Requirements 11.11**
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 14: Concurrent identical requests share one call',
    function (r) {
      return {
        key: 'k' + r.string(10),
        callers: r.int(1, 25),
        delayMs: r.int(0, 5),
        value: { n: r.int(-1000, 1000), s: r.string(8) }
      };
    },
    function (input) {
      var calls = 0;
      function fn() {
        calls++;
        var result = input.value;
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(result); }, input.delayMs);
        });
      }
      var promises = [];
      for (var i = 0; i < input.callers; i++) {
        promises.push(GZ.api.dedupe(input.key, fn));
      }
      // All callers made while the first call is pending share one invocation.
      if (calls !== 1) { return false; }
      return Promise.all(promises).then(function (results) {
        if (calls !== 1) { return false; }
        for (var j = 0; j < results.length; j++) {
          if (results[j] !== input.value) { return false; }
        }
        // After settling, a new call invokes fn again.
        return GZ.api.dedupe(input.key, fn).then(function (again) {
          return calls === 2 && again === input.value;
        });
      });
    },
    { runs: 100 }
  );

  // Feature: gamezone-95-dashboard, Property 15: Cache freshness, round trip and corruption safety
  // **Validates: Requirements 11.12, 17.1, 17.2**
  var FIXED_JUNK = ['', 'null', '[]', '42', '"str"', '{', '{"savedAt":"x","value":1}', '{"savedAt":1}', '{"value":1}', '[1,2]', 'undefined'];
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 15: Cache freshness, round trip and corruption safety',
    function (r) {
      return {
        key: 'gz-test-p15-' + r.string(10),
        value: { n: r.int(-100000, 100000), s: r.string(15), list: r.array(function (rr) { return rr.int(0, 99); }, 0, 5), flag: r.bool() },
        ttl: r.int(1, 100000),
        ageOffset: r.int(-3, 3),
        useFixedJunk: r.bool(),
        junk: r.string(30)
      };
    },
    function (input) {
      var api = GZ.api;
      var storage = null;
      try { storage = window.localStorage; } catch (e) { storage = null; }

      // Round trip.
      var before = Date.now();
      var written = api.cacheSet(input.key, input.value);
      var got = api.cacheGet(input.key);
      if (!got || typeof got.savedAt !== 'number' || got.savedAt < before) { return false; }
      GZ.assertEqual(got.value, input.value, 'round trip value');
      if (got.savedAt !== written.savedAt) { return false; }

      // Freshness is true exactly when age < ttl (boundaries at ttl-3 .. ttl+3).
      var age = input.ttl + input.ageOffset;
      var fresh = api.isFresh(got, input.ttl, got.savedAt + age);
      if (fresh !== (age < input.ttl)) { return false; }
      if (api.isFresh(null, input.ttl) !== false) { return false; }

      // Corruption: arbitrary strings under the key never throw; null unless a valid entry.
      var raw = input.useFixedJunk ? FIXED_JUNK[input.junk.length % FIXED_JUNK.length] : input.junk;
      if (storage) {
        storage.setItem(input.key, raw);
        var res = api.cacheGet(input.key); // must not throw
        var valid = false;
        try {
          var p = JSON.parse(raw);
          valid = p !== null && typeof p === 'object' && !Array.isArray(p) &&
            typeof p.savedAt === 'number' && isFinite(p.savedAt) && 'value' in p;
        } catch (e) { valid = false; }
        storage.removeItem(input.key);
        if (valid) { return res !== null; }
        return res === null;
      }
      return true;
    },
    { runs: 100 }
  );
  // Feature: gamezone-95-dashboard, Property 16: HTML escaping round trip
  // **Validates: Requirements 17.5**
  var ESC_PIECES = ['<', '>', '"', "'", '&', '&amp;', '&lt;', '&gt;', '&quot;', '&#39;', '&amp;lt;', '&#', ';', '<script>', 'a', 'Z', '9', ' ', '\u00e9', '\u2603', '\n'];
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 16: HTML escaping round trip',
    function (r) {
      var parts = r.array(function (rr) {
        return rr.bool() ? rr.pick(ESC_PIECES) : rr.string(6);
      }, 0, 12);
      return parts.join('');
    },
    function (s) {
      var esc = GZ.api.escapeHtml(s);
      if (/[<>"']/.test(esc)) { return false; }
      // Every & must begin one of the entities the escaper emits.
      if (/&(?!(amp|lt|gt|quot|#39);)/.test(esc)) { return false; }
      return GZ.api.unescapeHtml(esc) === s;
    },
    { runs: 100 }
  );
})();
