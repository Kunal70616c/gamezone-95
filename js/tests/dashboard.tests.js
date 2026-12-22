/* Dashboard tests (pure statistics functions in js/dashboard.js). */
(function () {
  'use strict';

  function genEntry(r, i) {
    var entry = { name: 'Game ' + i + ' ' + r.string(6), platform: r.pick(['NES', 'SNES', 'PS2', 'Wii']) };
    // Roughly one in six entries has no numeric sales value; duplicates are likely.
    if (r.int(0, 5) > 0) { entry.globalSales = r.int(0, 400) / 10; }
    else if (r.bool()) { entry.globalSales = null; }
    return entry;
  }

  // Feature: gamezone-95-dashboard, Property 10: Top-N selection is correct
  // **Validates: Requirements 10.3, 8.6**
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 10: Top-N selection is correct',
    function (r) {
      return { sales: r.array(genEntry, 0, 40), n: r.pick([10, 15, 20]) };
    },
    function (input) {
      var sales = input.sales;
      var n = input.n;
      var before = JSON.stringify(sales);
      var valid = sales.filter(function (e) { return typeof e.globalSales === 'number'; });
      var result = GZ.dashboard.topN(sales, n);

      GZ.assertEqual(result.length, Math.min(n, valid.length), 'result length');
      GZ.assertEqual(JSON.stringify(sales), before, 'input not mutated');

      var seen = [];
      result.forEach(function (e, i) {
        GZ.assert(sales.indexOf(e) !== -1, 'entry must come unchanged from input');
        GZ.assert(seen.indexOf(e) === -1, 'entry returned twice');
        seen.push(e);
        GZ.assert(typeof e.globalSales === 'number', 'entry has numeric sales');
        if (i > 0) { GZ.assert(result[i - 1].globalSales >= e.globalSales, 'non-increasing order'); }
      });

      if (result.length > 0) {
        var smallest = result[result.length - 1].globalSales;
        valid.forEach(function (e) {
          if (seen.indexOf(e) === -1) { GZ.assert(e.globalSales <= smallest, 'excluded entry exceeds smallest returned'); }
        });
      }
    },
    { runs: 100 }
  );

  // Feature: gamezone-95-dashboard, Property 11: Sales aggregates match the dataset
  // **Validates: Requirements 9.2, 9.3, 9.4, 9.5, 10.9, 8.6**
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 11: Sales aggregates match the dataset',
    function (r) {
      return r.array(genEntry, 0, 60);
    },
    function (sales) {
      var before = JSON.stringify(sales);
      function close(a, b) { return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)); }
      var valid = sales.filter(function (e) { return typeof e.globalSales === 'number'; });
      var expectedTotal = valid.reduce(function (s, e) { return s + e.globalSales; }, 0);

      GZ.assertEqual(GZ.dashboard.gamesTracked(sales), sales.length, 'gamesTracked equals length');

      var total = GZ.dashboard.totalUnits(sales);
      GZ.assert(close(total, expectedTotal), 'totalUnits ' + total + ' vs ' + expectedTotal);

      var best = GZ.dashboard.bestSeller(sales);
      if (valid.length === 0) {
        GZ.assert(best === null, 'bestSeller is null when no entry has sales');
      } else {
        var max = Math.max.apply(null, valid.map(function (e) { return e.globalSales; }));
        GZ.assert(best !== null && sales.indexOf(best) !== -1, 'bestSeller comes from input');
        GZ.assertEqual(best.globalSales, max, 'bestSeller has maximum sales');
      }

      var byPlatform = GZ.dashboard.salesByPlatform(sales);
      var sum = 0;
      Object.keys(byPlatform).forEach(function (p) {
        var expected = valid
          .filter(function (e) { return e.platform === p; })
          .reduce(function (s, e) { return s + e.globalSales; }, 0);
        GZ.assert(close(byPlatform[p], expected), 'platform ' + p + ' total ' + byPlatform[p] + ' vs ' + expected);
        sum += byPlatform[p];
      });
      GZ.assert(close(sum, total), 'platform totals sum ' + sum + ' equals totalUnits ' + total);
      GZ.assertEqual(JSON.stringify(sales), before, 'input not mutated');
    },
    { runs: 100 }
  );

  // Feature: gamezone-95-dashboard, Property 12: Franchise totals are sums of matching entries, sorted descending
  // **Validates: Requirements 9.6**
  var WORDS = ['mario', 'zelda', 'halo', 'sonic', 'fifa', 'wii', 'kart', 'party', 'gta', 'duty'];
  function genTitled(r, i) {
    var parts = [];
    var n = r.int(1, 3);
    for (var k = 0; k < n; k++) {
      var w = r.pick(WORDS);
      parts.push(r.bool() ? w.toUpperCase() : (r.bool() ? w.charAt(0).toUpperCase() + w.slice(1) : w));
    }
    var entry = { title: parts.join(' ') + ' ' + i, platform: r.pick(['NES', 'SNES', 'PS2', 'Wii']) };
    if (r.int(0, 5) > 0) { entry.globalSales = r.int(0, 400) / 10; }
    return entry;
  }
  function genRule(r, i) {
    var keywords = r.array(function (rr) {
      var w = rr.pick(WORDS);
      return rr.bool() ? w.toUpperCase() : w;
    }, 1, 3);
    return { name: 'Rule' + i, keywords: keywords };
  }

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 12: Franchise totals are sums of matching entries, sorted descending',
    function (r) {
      return { sales: r.array(genTitled, 0, 40), rules: r.array(genRule, 0, 6) };
    },
    function (input) {
      var sales = input.sales;
      var rules = input.rules;
      var before = JSON.stringify(sales) + JSON.stringify(rules);
      function close(a, b) { return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)); }
      function matches(rule, title) {
        var t = title.toLowerCase();
        return rule.keywords.some(function (k) { return t.indexOf(k.toLowerCase()) !== -1; });
      }

      var result = GZ.dashboard.franchiseTotals(sales, rules);

      rules.forEach(function (rule) {
        var matching = sales.filter(function (e) {
          return typeof e.globalSales === 'number' && matches(rule, e.title);
        });
        var expected = matching.reduce(function (s, e) { return s + e.globalSales; }, 0);
        var found = result.filter(function (x) { return x.name === rule.name; });
        if (matching.length === 0) {
          GZ.assertEqual(found.length, 0, 'rule ' + rule.name + ' without matches is omitted');
        } else {
          GZ.assertEqual(found.length, 1, 'rule ' + rule.name + ' appears once');
          GZ.assert(close(found[0].total, expected), rule.name + ' total ' + found[0].total + ' vs ' + expected);
        }
      });

      result.forEach(function (x, i) {
        if (i > 0) { GZ.assert(result[i - 1].total >= x.total, 'non-increasing order at ' + i); }
      });
      GZ.assertEqual(JSON.stringify(sales) + JSON.stringify(rules), before, 'inputs not mutated');
    },
    { runs: 100 }
  );

  // Feature: gamezone-95-dashboard, Property 13: Tooltip text contains title, platform and sales
  // **Validates: Requirements 10.6**
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 13: Tooltip text contains title, platform and sales',
    function (r) {
      var entry = genTitled(r, r.int(0, 999));
      entry.title = entry.title + ' ' + r.string(5);
      entry.globalSales = r.int(0, 4000) / 100;
      return entry;
    },
    function (entry) {
      var text = GZ.dashboard.formatTooltip(entry);
      GZ.assertEqual(typeof text, 'string', 'tooltip is a string');
      GZ.assert(text.indexOf(entry.title) !== -1, 'tooltip contains title: ' + text);
      GZ.assert(text.indexOf(entry.platform) !== -1, 'tooltip contains platform: ' + text);
      GZ.assert(text.indexOf(entry.globalSales.toFixed(2)) !== -1, 'tooltip contains sales figure: ' + text);
      GZ.assert(/million/i.test(text), 'tooltip states millions of units: ' + text);
    },
    { runs: 100 }
  );
})();
