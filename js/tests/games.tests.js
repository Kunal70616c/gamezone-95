/* Tests for js/games.js (normalization, status/countdown, platform grouping).
 * Later tasks append more games tests to this file.
 */
(function () {
  'use strict';
  var G = function () { return window.GZ.games; };
  var FAMILIES = ['PC', 'PlayStation', 'Xbox', 'Nintendo Switch'];
  var DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
  var DAY_MS = 86400000;

  function pad(n, w) { var s = String(n); while (s.length < w) { s = '0' + s; } return s; }
  function msToDate(ms) {
    var d = new Date(ms);
    return pad(d.getUTCFullYear(), 4) + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
  }
  // Random valid date string between 2000 and 2040.
  function genDate(r) {
    return msToDate(Date.UTC(2000, 0, 1) + r.int(0, 14600) * DAY_MS);
  }
  function maybe(r, fn) { return r.int(0, 3) === 0 ? r.pick([null, undefined, '', '   ', 42, {}]) : fn(r); }

  // ---- Property 1 ----
  function genRawGame(r) {
    var platformNames = ['PC', 'PlayStation 5', 'Xbox One', 'Nintendo Switch', 'Atari 2600', 'Web', 'macOS', 'PS Vita', ''];
    var raw = {};
    if (r.bool()) { raw.id = r.int(1, 99999); }
    raw.name = maybe(r, function (x) { return x.string(15); });
    raw.background_image = maybe(r, function (x) { return 'https://img.example/' + x.string(8, 'abc123'); });
    raw.released = r.pick([null, undefined, '', 'TBA', '2025-13-40', '2024-02-30', '12/05/2025',
      genDate(r), genDate(r), genDate(r), '  ' + genDate(r) + ' ']);
    if (r.int(0, 4) > 0) {
      raw.platforms = r.array(function (x) {
        var n = x.pick(platformNames.concat([x.string(10), null, undefined, 7]));
        return x.pick([{ platform: { name: n } }, { name: n }, n, null, {}]);
      }, 0, 6);
    }
    if (r.int(0, 4) > 0) {
      raw.genres = r.array(function (x) { return x.pick([{ name: x.string(8) }, { name: 'Action' }, null, {}, { name: '  ' }]); }, 0, 5);
    }
    if (r.int(0, 2) > 0) { raw.developers = r.array(function (x) { return x.pick([{ name: x.string(8) }, null, {}]); }, 0, 3); }
    if (r.int(0, 2) > 0) { raw.publishers = r.array(function (x) { return x.pick([{ name: x.string(8) }, null, {}]); }, 0, 3); }
    raw.description_raw = maybe(r, function (x) { return x.string(30); });
    return r.int(0, 15) === 0 ? r.pick([null, undefined, 5, 'x', [], {}]) : raw;
  }

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 1: Normalization yields complete, well-typed games',
    genRawGame,
    function (raw) {
      var g = G().normalizeGame(raw, { today: '2025-06-15' });
      if (typeof g.title !== 'string' || g.title.trim() === '') { return false; }
      if (!(g.cover === null || typeof g.cover === 'string')) { return false; }
      if (!(g.releaseDate === null || (typeof g.releaseDate === 'string' && DATE_FORMAT.test(g.releaseDate)))) { return false; }
      if (!Array.isArray(g.platforms)) { return false; }
      for (var i = 0; i < g.platforms.length; i++) {
        if (FAMILIES.indexOf(g.platforms[i]) === -1) { return false; }
      }
      if (!Array.isArray(g.genres)) { return false; }
      for (var j = 0; j < g.genres.length; j++) {
        if (typeof g.genres[j] !== 'string') { return false; }
      }
      if (!(g.developer === null || (typeof g.developer === 'string' && g.developer.trim() !== ''))) { return false; }
      return true;
    },
    { runs: 200 }
  );

  // ---- Property 2 ----
  function genStatusInput(r) {
    var today = genDate(r);
    var todayMs = Date.parse(today + 'T00:00:00Z');
    var release;
    switch (r.int(0, 4)) {
      case 0: release = null; break;
      case 1: release = today; break;
      case 2: release = msToDate(todayMs + r.int(1, 4000) * DAY_MS); break;
      case 3: release = msToDate(todayMs - r.int(1, 4000) * DAY_MS); break;
      default: release = genDate(r);
    }
    return { today: today, release: release, todayMs: todayMs };
  }

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 2: Status and countdown are consistent with dates',
    genStatusInput,
    function (c) {
      var status = G().computeStatus(c.release, c.today);
      var days = G().daysUntil(c.release, c.today);
      if (c.release === null) { return status === 'TBA' && days === null; }
      var relMs = Date.parse(c.release + 'T00:00:00Z');
      var expected = Math.round((relMs - c.todayMs) / DAY_MS);
      if (relMs < c.todayMs) { return status === 'RELEASED' && days === expected; }
      if (status !== 'UPCOMING') { return false; }
      if (typeof days !== 'number' || days < 0 || Math.floor(days) !== days || days !== expected) { return false; }
      return (days === 0) === (c.release === c.today);
    },
    { runs: 200 }
  );

  // ---- Property 3 ----
  // Each family has keywords; filler uses letters that cannot form any keyword.
  var KEYWORDS = [
    { word: 'PlayStation', family: 'PlayStation' }, { word: 'playstation 4', family: 'PlayStation' },
    { word: 'PS4', family: 'PlayStation' }, { word: 'PS5', family: 'PlayStation' }, { word: 'PSP', family: 'PlayStation' },
    { word: 'Xbox', family: 'Xbox' }, { word: 'Xbox Series S/X', family: 'Xbox' }, { word: 'XBOX ONE', family: 'Xbox' },
    { word: 'Nintendo Switch', family: 'Nintendo Switch' }, { word: 'nintendo switch', family: 'Nintendo Switch' },
    { word: 'PC', family: 'PC' }, { word: 'Windows', family: 'PC' }, { word: 'Linux', family: 'PC' },
    { word: 'macOS', family: 'PC' }, { word: 'Mac OS', family: 'PC' }
  ];
  var FILLER = 'bdfghjkqvz';

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 3: Platform grouping is closed and correct',
    function (r) {
      var kw = r.pick(KEYWORDS);
      var pre = r.bool() ? r.string(6, FILLER) + ' ' : '';
      var post = r.bool() ? ' ' + r.string(6, FILLER) : '';
      return { keyed: pre + kw.word + post, family: kw.family, any: r.string(20) };
    },
    function (c) {
      if (G().groupPlatform(c.keyed) !== c.family) { return false; }
      var out = G().groupPlatform(c.any);
      return out === null || FAMILIES.indexOf(out) !== -1;
    },
    { runs: 200 }
  );
})();

/* Properties 6-8: filtering, genre options and sorting (appended by task 4.6). */
(function () {
  'use strict';
  var G = function () { return window.GZ.games; };
  var DAY_MS = 86400000;
  var PLATFORMS = ['PC', 'PlayStation', 'Xbox', 'Nintendo Switch'];
  var GENRES = ['Action', 'RPG', 'Indie', 'action', 'Strategy', 'Sports', 'Puzzle'];
  var WORDS = ['Alpha', 'beta', 'GAMMA', 'Delta Force', 'Zed', 'quest', 'Star'];
  function pad(n, w) { var s = String(n); while (s.length < w) { s = '0' + s; } return s; }
  function msToDate(ms) {
    var d = new Date(ms);
    return pad(d.getUTCFullYear(), 4) + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
  }
  function subset(r, list) {
    return list.filter(function () { return r.int(0, 2) === 0; });
  }
  function genGame(r, i) {
    return {
      id: i,
      title: r.array(function (x) { return x.pick(WORDS); }, 1, 3).join(' ') + (r.bool() ? ' ' + r.string(4, 'abcXYZ') : ''),
      releaseDate: r.int(0, 4) === 0 ? null : msToDate(Date.UTC(2020, 0, 1) + r.int(0, 60) * DAY_MS),
      platforms: subset(r, PLATFORMS),
      genres: subset(r, GENRES)
    };
  }
  function genGames(r) { return r.array(genGame, 0, 25); }

  // ---- Property 6 ----
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 6: Filters and search return exactly the matching games',
    function (r) {
      var games = genGames(r);
      var search = '';
      switch (r.int(0, 2)) {
        case 0: search = ''; break;
        case 1: search = r.pick(WORDS); search = r.bool() ? search.toUpperCase() : search.toLowerCase(); break;
        default: search = r.string(3, 'abcaeiouXYZ ');
      }
      return {
        games: games,
        platform: r.pick(['ALL', undefined].concat(PLATFORMS)),
        genre: r.pick(['ALL', undefined].concat(GENRES)),
        search: search
      };
    },
    function (c) {
      var out = G().applyFilters(c.games, { platform: c.platform, genre: c.genre, search: c.search });
      var needle = c.search.trim().toLowerCase();
      var expected = c.games.filter(function (g) {
        if (c.platform && c.platform !== 'ALL' && g.platforms.indexOf(c.platform) === -1) { return false; }
        if (c.genre && c.genre !== 'ALL' && g.genres.indexOf(c.genre) === -1) { return false; }
        return g.title.toLowerCase().indexOf(needle) !== -1;
      });
      if (out.length !== expected.length) { return false; }
      for (var i = 0; i < out.length; i++) { if (out[i] !== expected[i]) { return false; } }
      return true;
    },
    { runs: 200 }
  );

  // ---- Property 7 ----
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 7: Genre options are the unique sorted union of genres',
    genGames,
    function (games) {
      var out = G().buildGenreOptions(games);
      var union = {};
      games.forEach(function (g) { g.genres.forEach(function (n) { union[n] = true; }); });
      var i;
      var seen = {};
      for (i = 0; i < out.length; i++) {
        if (seen[out[i]] || !union[out[i]]) { return false; }
        seen[out[i]] = true;
      }
      if (out.length !== Object.keys(union).length) { return false; }
      for (i = 1; i < out.length; i++) {
        if (out[i - 1].toLowerCase() > out[i].toLowerCase()) { return false; }
      }
      return true;
    },
    { runs: 200 }
  );

  // ---- Property 8 ----
  GZ.property(
    'Feature: gamezone-95-dashboard, Property 8: Sorting orders by date, puts TBA last and preserves the games',
    function (r) { return { games: genGames(r), direction: r.pick(['asc', 'desc']) }; },
    function (c) {
      var out = G().sortByRelease(c.games, c.direction);
      var i;
      if (out.length !== c.games.length) { return false; }
      // Permutation: same ids, each exactly once.
      var ids = out.map(function (g) { return g.id; }).sort(function (a, b) { return a - b; });
      for (i = 0; i < ids.length; i++) { if (ids[i] !== i) { return false; } }
      var sawTba = false;
      for (i = 0; i < out.length; i++) {
        if (out[i].releaseDate === null) { sawTba = true; continue; }
        if (sawTba) { return false; }
        if (i > 0 && out[i - 1].releaseDate !== null) {
          var a = out[i - 1].releaseDate, b = out[i].releaseDate;
          if (c.direction === 'asc' ? a > b : a < b) { return false; }
        }
      }
      return true;
    },
    { runs: 200 }
  );
})();

/* Property 9: diffing (appended by task 4.7). */
(function () {
  'use strict';
  var G = function () { return window.GZ.games; };

  function genVersion(r, id) {
    return {
      id: id,
      title: r.pick(['Alpha', 'Beta', 'Gamma']),
      releaseDate: r.pick([null, '2025-01-01', '2025-02-02']),
      platforms: r.pick([[], ['PC'], ['PC', 'Xbox']]),
      genres: r.pick([[], ['Action'], ['RPG', 'Indie']])
    };
  }
  // Unique ids per list, drawn from a small pool so prev/next overlap often.
  function genList(r) {
    var ids = [];
    for (var i = 0; i < 12; i++) { if (r.bool()) { ids.push(i); } }
    return ids.map(function (id) { return genVersion(r, id); });
  }
  function idsOf(list) { return list.map(function (g) { return g.id; }).sort(function (a, b) { return a - b; }); }
  function byId(list) { var m = {}; list.forEach(function (g) { m[g.id] = g; }); return m; }

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 9: Diffing identifies exactly what changed',
    function (r) {
      var prev = genList(r);
      var next = genList(r);
      // Make some shared ids carry identical content so both changed and unchanged occur.
      var pm = byId(prev);
      next = next.map(function (g) {
        return pm.hasOwnProperty(g.id) && r.bool() ? JSON.parse(JSON.stringify(pm[g.id])) : g;
      });
      return { prev: prev, next: next };
    },
    function (c) {
      var pm = byId(c.prev), nm = byId(c.next);
      var d = G().diffGames(c.prev, c.next);
      var expAdded = [], expRemoved = [], expChanged = [];
      c.next.forEach(function (g) {
        if (!pm.hasOwnProperty(g.id)) { expAdded.push(g.id); }
        else if (JSON.stringify(pm[g.id]) !== JSON.stringify(g)) { expChanged.push(g.id); }
      });
      c.prev.forEach(function (g) { if (!nm.hasOwnProperty(g.id)) { expRemoved.push(g.id); } });
      var sort = function (a) { return a.slice().sort(function (x, y) { return x - y; }); };
      if (JSON.stringify(idsOf(d.added)) !== JSON.stringify(sort(expAdded))) { return false; }
      if (JSON.stringify(idsOf(d.removed)) !== JSON.stringify(sort(expRemoved))) { return false; }
      if (JSON.stringify(idsOf(d.changed)) !== JSON.stringify(sort(expChanged))) { return false; }
      // Result lists hold game objects.
      return d.added.every(function (g) { return g === nm[g.id]; }) &&
        d.removed.every(function (g) { return g === pm[g.id]; }) &&
        d.changed.every(function (g) { return g === nm[g.id]; });
    },
    { runs: 200 }
  );

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 9: Diffing identifies exactly what changed (identical lists)',
    genList,
    function (list) {
      var d = G().diffGames(list, list);
      return d.added.length === 0 && d.removed.length === 0 && d.changed.length === 0;
    },
    { runs: 100 }
  );
})();

/* Property 5: source fallback chain (appended by task 4.8). */
(function () {
  'use strict';
  var G = function () { return window.GZ.games; };

  function genList(r, min) {
    return r.array(function (x, i) {
      return { id: i + 1, title: 'Game ' + x.string(6, 'abcXYZ'), releaseDate: null, platforms: [], genres: [] };
    }, min, 5);
  }

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 5: The source fallback chain never yields an empty list',
    function (r) {
      return {
        hasKey: r.bool(),
        apiOk: r.bool(),
        hasCache: r.bool(),
        live: genList(r, 1),
        cached: genList(r, 1),
        fallback: genList(r, 1)
      };
    },
    function (c) {
      var calls = 0;
      var deps = {
        apiKey: c.hasKey ? 'key-123' : '',
        fetchLive: function () {
          calls++;
          return c.apiOk ? Promise.resolve(c.live) : Promise.reject(new Error('network down'));
        },
        cacheEntry: c.hasCache ? { savedAt: 1, value: c.cached } : null,
        fallback: c.fallback
      };
      return G().resolveUpcoming(deps).then(function (res) {
        var expSource = c.hasKey && c.apiOk ? 'LIVE' : (c.hasCache ? 'CACHED' : 'SAMPLE');
        var expList = expSource === 'LIVE' ? c.live : (expSource === 'CACHED' ? c.cached : c.fallback);
        if (!Array.isArray(res.games) || res.games.length === 0) { return false; }
        if (res.source !== expSource) { return false; }
        if (res.games.length !== expList.length) { return false; }
        for (var i = 0; i < res.games.length; i++) {
          if (res.games[i].id !== expList[i].id || res.games[i].source !== expSource) { return false; }
        }
        return true;
      });
    },
    { runs: 100 }
  );
})();

/* Property 4: card rendering (appended by task 9.4). Needs a DOM; skips when document.createElement is missing. */
(function () {
  'use strict';
  var G = function () { return window.GZ.games; };
  var TODAY = '2025-06-15';
  var DAY_MS = 86400000;
  var PLATFORMS = ['PC', 'PlayStation', 'Xbox', 'Nintendo Switch'];
  // Markup-heavy text: includes real injection payloads plus random strings with < > &.
  var PAYLOADS = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '&lt;b&gt;', '&amp;', 'a<b>c</b>&d', '</div><iframe>'];

  function pad(n, w) { var s = String(n); while (s.length < w) { s = '0' + s; } return s; }
  function msToDate(ms) {
    var d = new Date(ms);
    return pad(d.getUTCFullYear(), 4) + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
  }
  function text(r) {
    var s = r.int(0, 3) === 0 ? r.pick(PAYLOADS) : '';
    s += r.string(12, 'abcXYZ <>&;/="\'');
    return s.trim() === '' ? 'x' + s : s;
  }
  function genGame(r) {
    var base = Date.parse(TODAY + 'T00:00:00Z');
    var release = r.int(0, 4) === 0 ? null : msToDate(base + r.int(-30, 60) * DAY_MS);
    var status = release === null ? 'TBA' : (release < TODAY ? 'RELEASED' : 'UPCOMING');
    return {
      id: r.int(1, 9999),
      title: text(r),
      cover: r.bool() ? null : 'https://img.example/' + r.string(6, 'abc123'),
      releaseDate: release,
      status: status,
      platforms: r.array(function (x) { return x.pick(PLATFORMS.concat([text(x)])); }, 0, 4),
      genres: r.array(text, 0, 3),
      developer: r.bool() ? null : text(r),
      description: null,
      source: r.pick(['LIVE', 'CACHED', 'SAMPLE'])
    };
  }

  function walk(node, fn) {
    fn(node);
    var kids = node.childNodes || [];
    for (var i = 0; i < kids.length; i++) { walk(kids[i], fn); }
  }
  function hasClass(n, c) { return (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1; }

  GZ.property(
    'Feature: gamezone-95-dashboard, Property 4: Card rendering is complete, optional-safe and escaped',
    genGame,
    function (g) {
      if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') { return true; }
      var card = G().createCard(g, { today: TODAY });
      var all = [];
      walk(card, function (n) { all.push(n); });
      var els = all.filter(function (n) { return n.nodeType === 1; });
      function byClass(c) { return els.filter(function (n) { return hasClass(n, c); }); }
      function textOf(c) { return byClass(c).map(function (n) { return n.textContent; }); }

      // Escaping: only the expected tags exist (no injected script/img/iframe/b ...), and exactly one img (the cover).
      var allowed = { article: 1, div: 1, img: 1, h3: 1, span: 1, p: 1 };
      for (var i = 0; i < els.length; i++) {
        if (!allowed[String(els[i].tagName).toLowerCase()]) { return false; }
      }
      var imgs = els.filter(function (n) { return String(n.tagName).toLowerCase() === 'img'; });
      if (imgs.length !== 1) { return false; }
      // Text nodes carry API text verbatim (no markup interpretation, no double escaping).
      var title = textOf('card-title');
      if (title.length !== 1 || title[0] !== g.title) { return false; }
      if (card.textContent.indexOf(g.title) === -1) { return false; }

      // Release date text.
      var rel = textOf('release-date');
      if (rel.length !== 1 || rel[0] !== (g.releaseDate || 'TBA')) { return false; }

      // Every platform.
      var plats = textOf('platform-tag');
      if (plats.length !== g.platforms.length) { return false; }
      for (var p = 0; p < plats.length; p++) { if (plats[p] !== g.platforms[p]) { return false; } }

      // First genre only when present.
      var genre = textOf('card-genre');
      if (g.genres.length) {
        if (genre.length !== 1 || genre[0].indexOf(g.genres[0]) === -1) { return false; }
      } else if (genre.length !== 0) { return false; }

      // Status label.
      var badge = textOf('status-badge')[0];
      var allowedLabels = g.status === 'TBA' ? ['TBA'] : g.status === 'RELEASED' ? ['RELEASED'] :
        (g.releaseDate === TODAY ? ['RELEASES TODAY'] : ['UPCOMING']);
      if (allowedLabels.indexOf(badge) === -1) { return false; }

      // Developer label iff developer is non-null.
      var dev = textOf('card-developer');
      if (g.developer === null) { return dev.length === 0; }
      return dev.length === 1 && dev[0].indexOf('DEVELOPER') !== -1 && dev[0].indexOf(g.developer) !== -1;
    },
    { runs: 200 }
  );
})();
