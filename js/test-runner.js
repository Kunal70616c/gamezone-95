/*
 * Minimal in-browser test runner (no Node, no libraries).
 * Usage (in js/tests/*.js, loaded by tests.html):
 *   GZ.test('name', function () { GZ.assert(1 === 1); });
 *   GZ.property('name', function (r) { return r.int(0, 9); }, function (x) { return x < 10; }, { runs: 100 });
 * A check passes when it returns anything other than false and does not throw.
 * Tests may return a Promise. Results are printed into #results by GZ.testRunner.run().
 */
(function () {
  'use strict';
  window.GZ = window.GZ || {};

  var tests = [];

  // ---- Seeded random generator (mulberry32) ----
  function createRandom(seed) {
    var a = seed >>> 0;
    function next() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    var r = {
      seed: seed,
      next: next,
      // Integer in [min, max], inclusive.
      int: function (min, max) {
        if (max === undefined) { max = min; min = 0; }
        return min + Math.floor(next() * (max - min + 1));
      },
      bool: function () { return next() < 0.5; },
      pick: function (list) { return list[Math.floor(next() * list.length)]; },
      // Random string; default charset includes markup characters and spaces.
      string: function (maxLen, charset) {
        var chars = charset || 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 <>&"\'-_:.';
        var len = r.int(0, maxLen === undefined ? 12 : maxLen);
        var s = '';
        for (var i = 0; i < len; i++) { s += chars.charAt(Math.floor(next() * chars.length)); }
        return s;
      },
      // Array of items produced by itemFn(r, index), length in [minLen, maxLen].
      array: function (itemFn, minLen, maxLen) {
        var n = r.int(minLen === undefined ? 0 : minLen, maxLen === undefined ? 10 : maxLen);
        var out = [];
        for (var i = 0; i < n; i++) { out.push(itemFn(r, i)); }
        return out;
      }
    };
    return r;
  }

  function show(v) {
    try {
      var s = JSON.stringify(v, function (k, x) { return x === undefined ? '__undefined__' : x; });
      return s === undefined ? String(v) : s;
    } catch (e) {
      return String(v);
    }
  }

  function assert(cond, msg) {
    if (!cond) { throw new Error(msg || 'Assertion failed'); }
  }

  function assertEqual(actual, expected, msg) {
    if (show(actual) !== show(expected)) {
      throw new Error((msg ? msg + ': ' : '') + 'expected ' + show(expected) + ' but got ' + show(actual));
    }
  }

  function test(name, fn) {
    tests.push({ name: name, kind: 'test', fn: fn });
  }

  function property(name, generator, check, opts) {
    var o = opts || {};
    tests.push({
      name: name,
      kind: 'property',
      fn: function () {
        var runs = o.runs || 100;
        var seed = o.seed === undefined ? 12345 : o.seed;
        var chain = Promise.resolve();
        function runOne(i) {
          // Each run has its own seed so a failure can be replayed.
          var runSeed = (seed + i * 7919) >>> 0;
          var input = generator(createRandom(runSeed));
          function fail(reason) {
            var err = new Error(reason);
            err.input = input;
            err.run = i + 1;
            err.seed = runSeed;
            throw err;
          }
          var res;
          try { res = check(input); } catch (e) { fail('check threw: ' + (e && e.message ? e.message : e)); }
          if (res && typeof res.then === 'function') {
            return res.then(function (v) { if (v === false) { fail('check returned false'); } },
              function (e) { fail('check rejected: ' + (e && e.message ? e.message : e)); });
          }
          if (res === false) { fail('check returned false'); }
        }
        for (var i = 0; i < runs; i++) {
          (function (n) { chain = chain.then(function () { return runOne(n); }); })(i);
        }
        return chain;
      }
    });
  }

  function run(container) {
    var passed = 0;
    var failed = 0;
    var summary = document.createElement('p');
    summary.id = 'summary';
    summary.textContent = 'Running ' + tests.length + ' tests...';
    container.appendChild(summary);
    var list = document.createElement('ul');
    list.style.listStyle = 'none';
    list.style.padding = '0';
    container.appendChild(list);

    function addLine(ok, name, detail) {
      var li = document.createElement('li');
      li.className = ok ? 'pass' : 'fail';
      li.style.color = ok ? '#0a7a2f' : '#b00020';
      li.style.margin = '4px 0';
      var head = document.createElement('div');
      head.textContent = (ok ? 'PASS ' : 'FAIL ') + name;
      li.appendChild(head);
      if (detail) {
        var pre = document.createElement('pre');
        pre.textContent = detail;
        pre.style.margin = '2px 0 0 16px';
        pre.style.whiteSpace = 'pre-wrap';
        li.appendChild(pre);
      }
      list.appendChild(li);
    }

    var chain = Promise.resolve();
    tests.forEach(function (t) {
      chain = chain.then(function () {
        return Promise.resolve().then(t.fn).then(function () {
          passed++;
          addLine(true, t.name);
        }, function (e) {
          failed++;
          var detail = (e && e.message ? e.message : String(e));
          if (e && 'input' in e) {
            detail += '\nfailing input (run ' + e.run + ', seed ' + e.seed + '): ' + show(e.input);
          }
          addLine(false, t.name, detail);
          if (window.console) { console.error(t.name, e); }
        });
      });
    });
    return chain.then(function () {
      summary.textContent = (failed === 0 ? 'ALL PASSED' : 'FAILURES') + ': ' + passed + ' passed, ' + failed + ' failed, ' + tests.length + ' total';
      summary.style.fontWeight = 'bold';
      summary.style.color = failed === 0 ? '#0a7a2f' : '#b00020';
      document.title = (failed === 0 ? 'PASS' : 'FAIL') + ' - GAMEZONE_95 tests';
      return { passed: passed, failed: failed, total: tests.length };
    });
  }

  window.GZ.test = test;
  window.GZ.property = property;
  window.GZ.assert = assert;
  window.GZ.assertEqual = assertEqual;
  window.GZ.createRandom = createRandom;
  window.GZ.testRunner = { run: run, tests: tests };
})();
