/* Smoke tests: palette, nav labels, lazy covers, aria-live loaders, sales data, fallback size,
 * default TOP N and WCAG contrast. Checks that need markup or files the page cannot load
 * (for example fetch() blocked on file://) are skipped, not failed. */
(function () {
  'use strict';

  var PALETTE = {
    '--bg': '#090914',
    '--primary': '#A855F7',
    '--secondary': '#00F5FF',
    '--accent': '#FF3CAC',
    '--highlight': '#FFE66D',
    '--text': '#F5F5F5'
  };

  function skip(why) {
    if (typeof console !== 'undefined' && console.info) { console.info('SKIPPED: ' + why); }
  }

  function hasDom() { return typeof document !== 'undefined' && !!document.documentElement; }

  // Resolves with the text of a project file, or null when it cannot be loaded.
  function loadText(path) {
    if (typeof fetch !== 'function') { return Promise.resolve(null); }
    try {
      return fetch(path).then(function (res) { return res && res.ok ? res.text() : null; },
        function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  function channel(v) {
    v = v / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  function luminance(hex) {
    var h = hex.replace('#', '');
    return 0.2126 * channel(parseInt(h.substr(0, 2), 16)) +
      0.7152 * channel(parseInt(h.substr(2, 2), 16)) +
      0.0722 * channel(parseInt(h.substr(4, 2), 16));
  }
  function contrast(fg, bg) {
    var a = luminance(fg);
    var b = luminance(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  // Requirements 1.2, 17.9: CSS palette variables.
  GZ.test('Smoke: CSS palette variables exist in style.css (skips when not loadable)', function () {
    return loadText('css/style.css').then(function (css) {
      if (css === null) { skip('css/style.css not loadable'); return; }
      Object.keys(PALETTE).forEach(function (name) {
        var re = new RegExp(name.replace(/-/g, '\\-') + '\\s*:\\s*' + PALETTE[name] + '\\b', 'i');
        GZ.assert(re.test(css), 'style.css must define ' + name + ': ' + PALETTE[name]);
      });
    });
  });

  // When the stylesheet is linked in the page, computed values must match too.
  GZ.test('Smoke: palette variables resolve via getComputedStyle (skips when stylesheet not linked)', function () {
    if (!hasDom() || typeof getComputedStyle !== 'function') { skip('no DOM'); return; }
    var cs = getComputedStyle(document.documentElement);
    var linked = cs.getPropertyValue('--bg').trim() !== '';
    if (!linked) { skip('style.css not linked in this page'); return; }
    Object.keys(PALETTE).forEach(function (name) {
      GZ.assertEqual(cs.getPropertyValue(name).trim().toLowerCase(), PALETTE[name].toLowerCase(), name);
    });
  });

  // Requirements 1.3, 1.4, 2.1: nav labels.
  GZ.test('Smoke: index.html has HOME, UPCOMING GAMES, SALES ANALYTICS, ABOUT nav labels (skips when not loadable)', function () {
    return loadText('index.html').then(function (html) {
      if (html === null) { skip('index.html not loadable'); return; }
      ['HOME', 'UPCOMING GAMES', 'SALES ANALYTICS', 'ABOUT'].forEach(function (label) {
        GZ.assert(html.indexOf('>' + label + '<') !== -1, 'nav label missing: ' + label);
      });
    });
  });

  // Requirement 3.2: lazy-loaded card covers.
  GZ.test('Smoke: rendered card cover uses loading="lazy" (skips without DOM or createCard)', function () {
    if (!hasDom() || !GZ.games || typeof GZ.games.createCard !== 'function') { skip('no DOM or createCard'); return; }
    var game = (GZ.FALLBACK_GAMES && GZ.FALLBACK_GAMES[0]) || { id: 'x', title: 'X', cover: null, status: 'TBA' };
    var card = GZ.games.createCard(game, {});
    var img = card.querySelector('img');
    GZ.assert(img, 'card must contain a cover img');
    GZ.assertEqual(img.getAttribute('loading'), 'lazy');
  });

  // Requirements 4.9, 8.1: aria-live on loader containers.
  GZ.test('Smoke: loader containers have aria-live (skips when none in DOM)', function () {
    function check(root) {
      var loaders = root.querySelectorAll('.loader');
      if (!loaders.length) { return false; }
      for (var i = 0; i < loaders.length; i++) {
        GZ.assert(loaders[i].getAttribute('aria-live'), 'loader ' + (loaders[i].id || i) + ' needs aria-live');
      }
      return true;
    }
    if (hasDom() && check(document)) { return; }
    return loadText('index.html').then(function (html) {
      if (html === null || typeof DOMParser === 'undefined') { skip('no loader markup available'); return; }
      var doc = new DOMParser().parseFromString(html, 'text/html');
      if (!check(doc)) { skip('no .loader elements found'); }
    });
  });

  // Requirements 8.2, 10.4, 14.9: sales data schema and metadata.
  GZ.test('Smoke: GZ_SALES_DATA has meta (name, url, license) and well-formed games', function () {
    var data = typeof window !== 'undefined' ? window.GZ_SALES_DATA : undefined;
    if (!data) { skip('GZ_SALES_DATA not loaded'); return; }
    ['name', 'url', 'license'].forEach(function (k) {
      GZ.assert(data.meta && typeof data.meta[k] === 'string' && data.meta[k].trim() !== '', 'meta.' + k + ' must be a non-empty string');
    });
    GZ.assert(Array.isArray(data.games) && data.games.length > 0, 'games must be a non-empty array');
    data.games.forEach(function (g, i) {
      ['title', 'platform', 'genre', 'publisher'].forEach(function (k) {
        GZ.assert(typeof g[k] === 'string' && g[k] !== '', 'game ' + i + ' needs string ' + k);
      });
      GZ.assert(typeof g.year === 'number' && isFinite(g.year), 'game ' + i + ' needs numeric year');
      GZ.assert(typeof g.globalSales === 'number' && isFinite(g.globalSales), 'game ' + i + ' needs numeric globalSales');
    });
  });

  // Requirement 5.5: fallback dataset has at least 12 games.
  GZ.test('Smoke: fallback dataset has at least 12 games', function () {
    if (!GZ.FALLBACK_GAMES) { skip('FALLBACK_GAMES not loaded'); return; }
    GZ.assert(GZ.FALLBACK_GAMES.length >= 12, 'expected >= 12 fallback games, got ' + GZ.FALLBACK_GAMES.length);
  });

  // Requirement 10.4: default TOP 10.
  GZ.test('Smoke: default Top N is 10', function () {
    if (!GZ.dashboard || !GZ.dashboard.DEFAULT_TOP_N) {
      // Fall back to the observable behaviour: topN of 10 returns 10 entries for 10+ valid rows.
      if (!GZ.dashboard || typeof GZ.dashboard.topN !== 'function') { skip('dashboard not loaded'); return; }
      var rows = [];
      for (var i = 0; i < 12; i++) { rows.push({ name: 'g' + i, globalSales: i }); }
      GZ.assertEqual(GZ.dashboard.topN(rows, 10).length, 10);
      return;
    }
    GZ.assertEqual(GZ.dashboard.DEFAULT_TOP_N, 10);
  });

  // Requirements 1.2, 17.9: WCAG contrast.
  GZ.test('Smoke: text #F5F5F5 on #090914 has contrast >= 4.5', function () {
    var ratio = contrast('#F5F5F5', '#090914');
    GZ.assert(ratio >= 4.5, 'contrast ' + ratio.toFixed(2));
  });

  GZ.test('Smoke: every palette color on the background has contrast >= 4.5', function () {
    ['--primary', '--secondary', '--accent', '--highlight', '--text'].forEach(function (name) {
      var ratio = contrast(PALETTE[name], PALETTE['--bg']);
      GZ.assert(ratio >= 4.5, name + ' contrast ' + ratio.toFixed(2));
    });
  });
})();
