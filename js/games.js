/* GAMEZONE_95 - upcoming games logic.
 * Classic script. Attaches public functions to window.GZ.games.
 * Later tasks extend this file by adding entries to the `api` object
 * (see "Public API" at the bottom) and new sections above it.
 */
(function () {
  'use strict';
  window.GZ = window.GZ || {};

  // ---------------------------------------------------------------
  // Pure normalization helpers (no DOM access)
  // ---------------------------------------------------------------

  var DAY_MS = 86400000;
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  /** Parses 'YYYY-MM-DD' into UTC midnight ms. Returns null when invalid. */
  function parseDateOnly(value) {
    if (typeof value !== 'string') return null;
    var m = DATE_RE.exec(value.trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var ms = Date.UTC(y, mo - 1, d);
    var check = new Date(ms);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
      return null;
    }
    return ms;
  }

  /**
   * Converts a "today" argument to UTC-midnight ms of its calendar date.
   * Accepts 'YYYY-MM-DD', a Date (its local calendar date is used) or a
   * timestamp number (local calendar date). Defaults to the current date.
   */
  function toDayMs(today) {
    if (typeof today === 'string') {
      var parsed = parseDateOnly(today);
      if (parsed !== null) return parsed;
    }
    var d;
    if (today instanceof Date) d = today;
    else if (typeof today === 'number' && isFinite(today)) d = new Date(today);
    else d = new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }

  /** Maps a RAWG platform name to a platform family, or null. */
  function groupPlatform(name) {
    if (typeof name !== 'string') return null;
    var n = name.toLowerCase();
    if (n.indexOf('playstation') !== -1 || /\bps\s?[1-5]\b/.test(n) || /\bpsp\b/.test(n) || n.indexOf('ps vita') !== -1) {
      return 'PlayStation';
    }
    if (n.indexOf('xbox') !== -1) return 'Xbox';
    if (n.indexOf('nintendo switch') !== -1) return 'Nintendo Switch';
    if (/\bpc\b/.test(n) || n.indexOf('windows') !== -1 || n.indexOf('linux') !== -1 ||
        n.indexOf('macos') !== -1 || n.indexOf('mac os') !== -1) {
      return 'PC';
    }
    return null;
  }

  /** RELEASED when before today, UPCOMING when today or later, TBA when no valid date. */
  function computeStatus(releaseDate, today) {
    var rel = parseDateOnly(releaseDate);
    if (rel === null) return 'TBA';
    return rel < toDayMs(today) ? 'RELEASED' : 'UPCOMING';
  }

  /** Whole calendar days from today to releaseDate (negative when past, null when no valid date). */
  function daysUntil(releaseDate, today) {
    var rel = parseDateOnly(releaseDate);
    if (rel === null) return null;
    return Math.round((rel - toDayMs(today)) / DAY_MS);
  }

  function nonEmptyString(v) {
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
  }

  function namesOf(list, pick) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var name = nonEmptyString(pick ? pick(item) : (item && item.name));
      if (name !== null) out.push(name);
    }
    return out;
  }

  /** RAWG game object -> normalized Game (see design.md Data Models). */
  function normalizeGame(raw, opts) {
    raw = raw && typeof raw === 'object' ? raw : {};
    opts = opts || {};

    var releaseDate = parseDateOnly(raw.released) !== null ? raw.released.trim() : null;

    var platforms = [];
    var rawPlatforms = Array.isArray(raw.platforms) ? raw.platforms : [];
    for (var i = 0; i < rawPlatforms.length; i++) {
      var p = rawPlatforms[i];
      var pname = typeof p === 'string' ? p : (p && p.platform && p.platform.name) || (p && p.name);
      var group = groupPlatform(pname);
      if (group !== null && platforms.indexOf(group) === -1) platforms.push(group);
    }

    var genres = namesOf(raw.genres).filter(function (g, idx, arr) { return arr.indexOf(g) === idx; });

    var devs = namesOf(raw.developers);
    var pubs = namesOf(raw.publishers);
    var developer = devs.length ? devs[0] : (pubs.length ? pubs[0] : null);

    var title = nonEmptyString(raw.name) || nonEmptyString(raw.title) || 'Untitled';
    var id = raw.id !== undefined && raw.id !== null ? raw.id : title;

    return {
      id: id,
      title: title,
      cover: nonEmptyString(raw.background_image),
      releaseDate: releaseDate,
      status: computeStatus(releaseDate, opts.today),
      platforms: platforms,
      genres: genres,
      developer: developer,
      description: nonEmptyString(raw.description_raw),
      source: opts.source || 'LIVE'
    };
  }

  // ---------------------------------------------------------------
  // Filtering, sorting, genre options and diffing (pure, no DOM)
  // ---------------------------------------------------------------
  /**
   * Filters games by platform group, genre and case-insensitive title substring.
   * platform/genre of 'ALL' (or empty/undefined) means no restriction.
   * Returns a new array; the input is not modified.
   */
  function applyFilters(games, filters) {
    var f = filters || {};
    var platform = f.platform && f.platform !== 'ALL' ? f.platform : null;
    var genre = f.genre && f.genre !== 'ALL' ? f.genre : null;
    var search = typeof f.search === 'string' ? f.search.trim().toLowerCase() : '';
    return (Array.isArray(games) ? games : []).filter(function (g) {
      if (!g) return false;
      if (platform !== null && (!Array.isArray(g.platforms) || g.platforms.indexOf(platform) === -1)) return false;
      if (genre !== null && (!Array.isArray(g.genres) || g.genres.indexOf(genre) === -1)) return false;
      if (search !== '' && String(g.title).toLowerCase().indexOf(search) === -1) return false;
      return true;
    });
  }
  /**
   * Returns a new array ordered by release date. direction 'desc' sorts newest
   * first; anything else sorts oldest first. Games with a null/invalid date
   * (TBA) always come last. The sort is stable.
   */
  function sortByRelease(games, direction) {
    var sign = String(direction).toLowerCase() === 'desc' ? -1 : 1;
    var dated = [], tba = [];
    (Array.isArray(games) ? games : []).forEach(function (g) {
      var ms = g ? parseDateOnly(g.releaseDate) : null;
      if (ms === null) tba.push(g);
      else dated.push({ g: g, ms: ms, i: dated.length });
    });
    dated.sort(function (a, b) { return (a.ms - b.ms) * sign || a.i - b.i; });
    return dated.map(function (d) { return d.g; }).concat(tba);
  }
  /** Unique genre names across all games, sorted alphabetically (case-insensitive). */
  function buildGenreOptions(games) {
    var seen = {}, out = [];
    (Array.isArray(games) ? games : []).forEach(function (g) {
      if (!g || !Array.isArray(g.genres)) return;
      g.genres.forEach(function (name) {
        if (typeof name === 'string' && name !== '' && !seen[name]) { seen[name] = true; out.push(name); }
      });
    });
    return out.sort(function (a, b) {
      var la = a.toLowerCase(), lb = b.toLowerCase();
      return la < lb ? -1 : la > lb ? 1 : (a < b ? -1 : a > b ? 1 : 0);
    });
  }
  /** Structural deep equality for JSON-like values. */
  function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
      return a !== a && b !== b; // NaN equals NaN
    }
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(b, ka[i]) || !deepEqual(a[ka[i]], b[ka[i]])) return false;
    }
    return true;
  }
  /**
   * Compares two game lists keyed by id.
   * added: ids only in next; removed: only in prev; changed: shared ids whose
   * content differs (deep compare, `next` version returned); unchanged: shared
   * ids with equal content. Every list holds game objects.
   */
  function diffGames(prev, next) {
    var prevMap = {}, nextIds = {};
    (Array.isArray(prev) ? prev : []).forEach(function (g) { if (g) prevMap[g.id] = g; });
    var res = { added: [], removed: [], changed: [], unchanged: [] };
    (Array.isArray(next) ? next : []).forEach(function (g) {
      if (!g || nextIds[g.id]) return;
      nextIds[g.id] = true;
      if (!Object.prototype.hasOwnProperty.call(prevMap, g.id)) res.added.push(g);
      else if (deepEqual(prevMap[g.id], g)) res.unchanged.push(g);
      else res.changed.push(g);
    });
    Object.keys(prevMap).forEach(function (id) {
      if (!nextIds[id]) res.removed.push(prevMap[id]);
    });
    return res;
  }
  // ---------------------------------------------------------------
  // Upcoming games: fetch, cache and fallback chain
  // ---------------------------------------------------------------
  var RAWG_BASE = 'https://api.rawg.io/api/games';
  var UPCOMING_CACHE_KEY = 'gz95:upcoming';
  var DETAILS_CACHE_PREFIX = 'gz95:game:';

  function cfg() { return (window.GZ && window.GZ.CONFIG) || {}; }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function formatLocalDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /** Builds the RAWG upcoming-games URL: today .. ~1 year ahead, ordered by release date. */
  function buildUpcomingUrl(apiKey, now) {
    var start = now instanceof Date ? now : new Date();
    var end = new Date(start.getFullYear() + 1, start.getMonth(), start.getDate());
    return RAWG_BASE + '?key=' + encodeURIComponent(apiKey) +
      '&dates=' + formatLocalDate(start) + ',' + formatLocalDate(end) +
      '&ordering=released&page_size=' + (cfg().PAGE_SIZE || 40);
  }

  /** Copies a game list, tagging each game with the data source. */
  function tagSource(list, source) {
    return list.map(function (g) {
      var c = {};
      for (var k in g) { if (Object.prototype.hasOwnProperty.call(g, k)) c[k] = g[k]; }
      c.source = source;
      return c;
    });
  }

  function isNonEmptyList(v) { return Array.isArray(v) && v.length > 0; }

  /**
   * Decides which data to show. Fallback chain, first usable wins:
   *   1. LIVE   - API key present and fetchLive() resolves a non-empty list.
   *   2. CACHED - API skipped (no key) or failed/empty, and cacheEntry holds a non-empty list
   *               (any age: stale data beats sample data).
   *   3. SAMPLE - bundled fallback dataset (never empty).
   * Injectable deps keep this testable without network or storage:
   *   {apiKey, fetchLive: () => Promise<Game[]>, cacheEntry: {savedAt, value}|null, fallback: Game[]}
   * Resolves {games, source, error?}; never rejects. On LIVE it also returns `live: true`
   * so callers know to write the cache.
   */
  function resolveUpcoming(deps) {
    deps = deps || {};
    var hasKey = typeof deps.apiKey === 'string' && deps.apiKey.trim() !== '';
    var cached = deps.cacheEntry && isNonEmptyList(deps.cacheEntry.value) ? deps.cacheEntry.value : null;
    var fallback = isNonEmptyList(deps.fallback) ? deps.fallback : [];

    function useFallbacks(error) {
      var res;
      if (cached) res = { games: tagSource(cached, 'CACHED'), source: 'CACHED' };
      else res = { games: tagSource(fallback, 'SAMPLE'), source: 'SAMPLE' };
      if (error) res.error = error;
      return res;
    }

    if (!hasKey || typeof deps.fetchLive !== 'function') {
      return Promise.resolve(useFallbacks(null));
    }
    var attempt;
    try { attempt = Promise.resolve(deps.fetchLive()); } catch (e) { attempt = Promise.reject(e); }
    return attempt.then(function (list) {
      if (isNonEmptyList(list)) return { games: tagSource(list, 'LIVE'), source: 'LIVE', live: true };
      return useFallbacks(new Error('Empty response'));
    }, function (err) {
      return useFallbacks(err || new Error('Request failed'));
    });
  }

  /** Requests and normalizes upcoming games from RAWG. Rejects on API failure. */
  function fetchUpcomingLive(apiKey) {
    return window.GZ.api.fetchJson(buildUpcomingUrl(apiKey)).then(function (data) {
      var results = data && Array.isArray(data.results) ? data.results : [];
      return results.map(function (r) { return normalizeGame(r, { source: 'LIVE' }); });
    });
  }

  /**
   * Cache-aware, deduplicated upcoming-games fetch. Resolves {games, source}.
   * A cache entry younger than CACHE_TTL_MS is returned (CACHED) without calling RAWG
   * unless opts.force is true. Concurrent calls share one in-flight request.
   */
  function fetchUpcoming(opts) {
    var force = !!(opts && opts.force);
    var A = window.GZ.api;
    var config = cfg();
    var entry = A.cacheGet(UPCOMING_CACHE_KEY);

    if (!force && entry && isNonEmptyList(entry.value) && A.isFresh(entry, config.CACHE_TTL_MS || 60000)) {
      return Promise.resolve({ games: tagSource(entry.value, 'CACHED'), source: 'CACHED' });
    }
    return A.dedupe('upcoming' + (force ? ':force' : ''), function () {
      return resolveUpcoming({
        apiKey: config.RAWG_API_KEY,
        fetchLive: function () { return fetchUpcomingLive(config.RAWG_API_KEY); },
        cacheEntry: entry,
        fallback: window.GZ.FALLBACK_GAMES
      }).then(function (res) {
        if (res.live) A.cacheSet(UPCOMING_CACHE_KEY, res.games);
        return { games: res.games, source: res.source };
      });
    });
  }

  /**
   * Fetches full details (description, developers, publishers) for one game on demand
   * (GET /games/{id}), for the detail modal. Deduplicated per id and cached for CACHE_TTL_MS.
   * Resolves a normalized game, or null when there is no key or the request fails
   * with no cached copy (the modal then shows the card data it already has).
   */
  function fetchGameDetails(id) {
    var A = window.GZ.api;
    var config = cfg();
    var key = DETAILS_CACHE_PREFIX + id;
    var entry = A.cacheGet(key);
    if (entry && entry.value && A.isFresh(entry, config.CACHE_TTL_MS || 60000)) {
      return Promise.resolve(entry.value);
    }
    var stale = entry && entry.value ? entry.value : null;
    var apiKey = config.RAWG_API_KEY;
    if (typeof apiKey !== 'string' || apiKey.trim() === '') return Promise.resolve(stale);
    return A.dedupe(key, function () {
      var url = RAWG_BASE + '/' + encodeURIComponent(id) + '?key=' + encodeURIComponent(apiKey);
      return A.fetchJson(url).then(function (raw) {
        var game = normalizeGame(raw, { source: 'LIVE' });
        A.cacheSet(key, game);
        return game;
      }).catch(function () { return stale; });
    });
  }

  // ---------------------------------------------------------------
  // Card rendering (DOM). All API text is inserted with textContent.
  // ---------------------------------------------------------------
  var PLACEHOLDER_COVER = 'assets/images/placeholder-cover.svg';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /** Status label and badge class for a game. */
  function statusInfo(game, today) {
    var days = daysUntil(game.releaseDate, today);
    if (game.status === 'UPCOMING' && days === 0) return { label: 'RELEASES TODAY', cls: 'badge-today', days: 0 };
    if (game.status === 'UPCOMING') return { label: 'UPCOMING', cls: 'badge-upcoming', days: days };
    if (game.status === 'RELEASED') return { label: 'RELEASED', cls: 'badge-released', days: days };
    return { label: 'TBA', cls: 'badge-upcoming', days: null };
  }

  /**
   * Builds one game card element.
   * opts: {onActivate(game, cardEl), today}. Enter/Space/click call onActivate.
   */
  function createCard(game, opts) {
    opts = opts || {};
    game = game || {};
    var info = statusInfo(game, opts.today);

    var card = el('article', 'game-card');
    card.setAttribute('data-id', String(game.id));
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', 'View details for ' + (game.title || 'game'));

    var cover = el('div', 'card-cover');
    var img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = '';
    img.decoding = 'async';
    var swapped = false;
    img.addEventListener('error', function () {
      if (swapped) return;
      swapped = true;
      img.src = PLACEHOLDER_COVER;
    });
    if (typeof game.cover === 'string' && game.cover.trim() !== '') {
      img.src = game.cover;
    } else {
      swapped = true;
      img.src = PLACEHOLDER_COVER;
    }
    cover.appendChild(img);
    card.appendChild(cover);

    var body = el('div', 'card-body');
    body.appendChild(el('h3', 'card-title', game.title));

    var badge = el('span', 'status-badge ' + info.cls, info.label);
    body.appendChild(badge);
    if (game.source === 'SAMPLE') body.appendChild(el('span', 'status-badge badge-sample', 'SAMPLE'));

    body.appendChild(el('p', 'release-date', game.releaseDate || 'TBA'));
    if (game.status === 'UPCOMING' && info.days !== null && info.days > 0) {
      body.appendChild(el('p', 'card-meta card-countdown', info.days + (info.days === 1 ? ' DAY' : ' DAYS') + ' REMAINING'));
    }

    if (Array.isArray(game.platforms) && game.platforms.length) {
      var plats = el('p', 'card-platforms');
      game.platforms.forEach(function (p) { plats.appendChild(el('span', 'platform-tag', p)); });
      body.appendChild(plats);
    }

    var details = el('div', 'card-details');
    if (Array.isArray(game.genres) && game.genres.length) {
      details.appendChild(el('p', 'card-meta card-genre', 'GENRE: ' + game.genres[0]));
    }
    if (typeof game.developer === 'string' && game.developer.trim() !== '') {
      details.appendChild(el('p', 'card-developer', 'DEVELOPER: ' + game.developer));
    }
    body.appendChild(details);
    card.appendChild(body);

    function activate() { if (typeof opts.onActivate === 'function') opts.onActivate(game, card); }
    card.addEventListener('click', activate);
    card.addEventListener('keydown', function (e) {
      if (e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        activate();
      }
    });
    card._gzGame = game;
    return card;
  }

  /** Appends n skeleton placeholder cards (replacing current content). */
  function renderSkeletons(container, n) {
    if (!container) return;
    while (container.firstChild) container.removeChild(container.firstChild);
    container._gzGames = [];
    var count = typeof n === 'number' && n > 0 ? Math.floor(n) : 0;
    for (var i = 0; i < count; i++) {
      var s = el('div', 'skeleton-card');
      s.setAttribute('aria-hidden', 'true');
      container.appendChild(s);
    }
  }

  function setEmptyState(opts, show) {
    var empty = opts.emptyEl || document.getElementById('upcoming-empty');
    if (!empty) return;
    if (show && !empty.querySelector('[data-role="reset-filters"]')) {
      var btn = el('button', 'btn', 'RESET FILTERS');
      btn.type = 'button';
      btn.setAttribute('data-role', 'reset-filters');
      btn.addEventListener('click', function () {
        if (typeof opts.onReset === 'function') opts.onReset();
      });
      empty.appendChild(document.createTextNode(' '));
      empty.appendChild(btn);
    }
    empty.hidden = !show;
  }

  /**
   * Keyed (data-id) diff render. Only added/removed/changed cards touch the DOM;
   * unchanged cards stay in place; nothing happens when the list is unchanged.
   * opts: {visibleCount, onActivate, onReset, today, emptyEl}.
   * Returns {added, removed, changed, touched}.
   */
  function renderGrid(container, games, opts) {
    opts = opts || {};
    var result = { added: 0, removed: 0, changed: 0, touched: false };
    if (!container) return result;

    var list = [], seen = {};
    (Array.isArray(games) ? games : []).forEach(function (g) {
      if (!g || seen[g.id]) return;
      seen[g.id] = true;
      list.push(g);
    });
    var limit = typeof opts.visibleCount === 'number' && opts.visibleCount >= 0 ? Math.floor(opts.visibleCount) : list.length;
    var next = list.slice(0, limit);

    // Remove anything that is not a keyed card (skeletons, stale markup).
    var nodes = {}, stray = [];
    for (var c = container.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 1 && c.hasAttribute('data-id')) nodes[c.getAttribute('data-id')] = c;
      else stray.push(c);
    }
    stray.forEach(function (n) { container.removeChild(n); result.touched = true; });
    var prev = stray.length || !Array.isArray(container._gzGames) ? [] : container._gzGames;
    if (stray.length === 0 && !Array.isArray(container._gzGames)) {
      prev = Object.keys(nodes).map(function (k) { return nodes[k]._gzGame; }).filter(Boolean);
    }

    var diff = diffGames(prev, next);
    var orderSame = true;
    var kids = container.children;
    if (kids.length !== next.length) orderSame = false;
    else for (var i = 0; i < next.length; i++) {
      if (kids[i].getAttribute('data-id') !== String(next[i].id)) { orderSame = false; break; }
    }

    if (diff.added.length || diff.removed.length || diff.changed.length || !orderSame) {
      diff.removed.forEach(function (g) {
        var n = nodes[String(g.id)];
        if (n && n.parentNode === container) container.removeChild(n);
        delete nodes[String(g.id)];
      });
      diff.changed.forEach(function (g) {
        var old = nodes[String(g.id)];
        var fresh = createCard(g, opts);
        if (old && old.parentNode === container) container.replaceChild(fresh, old);
        nodes[String(g.id)] = fresh;
      });
      diff.added.forEach(function (g) { nodes[String(g.id)] = createCard(g, opts); });

      var cursor = container.firstChild;
      next.forEach(function (g) {
        var node = nodes[String(g.id)];
        if (!node) { node = nodes[String(g.id)] = createCard(g, opts); }
        if (node === cursor) cursor = cursor.nextSibling;
        else container.insertBefore(node, cursor);
      });
      result.added = diff.added.length;
      result.removed = diff.removed.length;
      result.changed = diff.changed.length;
      result.touched = true;
    }

    container._gzGames = next;
    setEmptyState(opts, next.length === 0);
    return result;
  }

  // ---------------------------------------------------------------
  // Game detail modal (DOM). All text is inserted with textContent.
  // ---------------------------------------------------------------
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
    'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  var modalState = null;

  /** Plain text from a string that may contain HTML (parsed inertly, never executed). */
  function stripTags(s) {
    if (typeof s !== 'string') return '';
    var text;
    try {
      var doc = new DOMParser().parseFromString(s, 'text/html');
      text = doc.body ? doc.body.textContent : '';
    } catch (e) {
      text = s.replace(/<[^>]*>/g, '');
    }
    return String(text || '').replace(/\s+\n/g, '\n').trim();
  }

  function modalRow(label, value) {
    var row = el('p', 'modal-row');
    row.appendChild(el('strong', 'modal-label', label + ': '));
    row.appendChild(el('span', 'modal-value', value));
    return row;
  }

  function fillModalBody(body, game, descState) {
    while (body.firstChild) body.removeChild(body.firstChild);
    var info = statusInfo(game);
    body.appendChild(modalRow('RELEASE DATE', game.releaseDate || 'TBA'));
    body.appendChild(modalRow('STATUS', info.label));
    if (game.status === 'UPCOMING' && info.days !== null && info.days > 0) {
      body.appendChild(modalRow('COUNTDOWN', info.days + (info.days === 1 ? ' DAY' : ' DAYS') + ' REMAINING'));
    }
    if (Array.isArray(game.platforms) && game.platforms.length) {
      body.appendChild(modalRow('PLATFORMS', game.platforms.join(', ')));
    }
    if (Array.isArray(game.genres) && game.genres.length) {
      body.appendChild(modalRow('GENRES', game.genres.join(', ')));
    }
    if (typeof game.developer === 'string' && game.developer.trim() !== '') {
      body.appendChild(modalRow('DEVELOPER / PUBLISHER', game.developer));
    }
    var desc = stripTags(game.description);
    if (desc !== '') {
      body.appendChild(el('p', 'modal-description', desc));
    } else if (descState === 'loading') {
      body.appendChild(el('p', 'modal-description modal-loading', 'LOADING DETAILS...'));
    }
  }

  function trapTab(e, dialog) {
    var nodes = Array.prototype.filter.call(dialog.querySelectorAll(FOCUSABLE), function (n) { return !n.hidden; });
    if (!nodes.length) { e.preventDefault(); dialog.focus(); return; }
    var first = nodes[0], last = nodes[nodes.length - 1], active = document.activeElement;
    if (!dialog.contains(active) || active === dialog) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  /**
   * Opens the detail dialog for a game inside #modal-root. Any open modal is closed first.
   * opener: element that regains focus on close. opts.onModalChange(bool) reports open/close.
   * Returns the dialog element, or null when #modal-root is missing.
   */
  function openModal(game, opener, opts) {
    var root = document.getElementById('modal-root');
    if (!root) return null;
    if (modalState) closeModal();
    opts = opts || {};
    game = game || {};

    var overlay = el('div', 'modal-overlay');
    var dialog = el('div', 'modal-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.tabIndex = -1;
    var titleId = 'modal-title-' + String(game.id).replace(/[^A-Za-z0-9_-]/g, '_');
    dialog.setAttribute('aria-labelledby', titleId);

    var closeBtn = el('button', 'btn modal-close', 'CLOSE');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close game details');
    dialog.appendChild(closeBtn);

    var title = el('h2', 'modal-title', game.title || 'Untitled');
    title.id = titleId;
    dialog.appendChild(title);

    var coverWrap = el('div', 'modal-cover');
    var img = document.createElement('img');
    img.alt = '';
    var swapped = false;
    img.addEventListener('error', function () {
      if (swapped) return;
      swapped = true;
      img.src = PLACEHOLDER_COVER;
    });
    if (typeof game.cover === 'string' && game.cover.trim() !== '') img.src = game.cover;
    else { swapped = true; img.src = PLACEHOLDER_COVER; }
    coverWrap.appendChild(img);
    dialog.appendChild(coverWrap);

    var body = el('div', 'modal-body');
    dialog.appendChild(body);
    overlay.appendChild(dialog);

    var needsDetails = !(typeof game.description === 'string' && game.description.trim() !== '') ||
      !(typeof game.developer === 'string' && game.developer.trim() !== '');
    var canFetch = needsDetails && window.GZ.games && typeof window.GZ.games.fetchGameDetails === 'function';
    fillModalBody(body, game, canFetch ? 'loading' : 'idle');

    var state = {
      root: root, overlay: overlay, dialog: dialog, opener: opener || null,
      onModalChange: typeof opts.onModalChange === 'function' ? opts.onModalChange : null,
      prevOverflow: document.body.style.overflow, closed: false
    };
    modalState = state;

    state.onKeydown = function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); closeModal(); }
      else if (e.key === 'Tab') trapTab(e, dialog);
    };
    state.onOverlayClick = function (e) { if (e.target === overlay) closeModal(); };
    state.onCloseClick = function () { closeModal(); };
    document.addEventListener('keydown', state.onKeydown, true);
    overlay.addEventListener('click', state.onOverlayClick);
    closeBtn.addEventListener('click', state.onCloseClick);
    state.closeBtn = closeBtn;

    root.appendChild(overlay);
    document.body.classList.add('modal-open');
    document.body.style.overflow = 'hidden';
    closeBtn.focus();
    if (state.onModalChange) state.onModalChange(true);

    if (canFetch) {
      var p;
      try { p = Promise.resolve(window.GZ.games.fetchGameDetails(game.id)); } catch (err) { p = Promise.resolve(null); }
      p.then(function (details) {
        if (state.closed) return;
        var merged = {};
        for (var k in game) { if (Object.prototype.hasOwnProperty.call(game, k)) merged[k] = game[k]; }
        if (details && typeof details === 'object') {
          if (!nonEmptyString(merged.description) && nonEmptyString(details.description)) merged.description = details.description;
          if (!nonEmptyString(merged.developer) && nonEmptyString(details.developer)) merged.developer = details.developer;
        }
        fillModalBody(body, merged, 'done');
      }, function () {
        if (!state.closed) fillModalBody(body, game, 'done');
      });
    }
    return dialog;
  }

  /** Closes the open modal, removes its listeners, unlocks scroll and restores focus. */
  function closeModal() {
    var state = modalState;
    if (!state) return;
    modalState = null;
    state.closed = true;
    document.removeEventListener('keydown', state.onKeydown, true);
    state.overlay.removeEventListener('click', state.onOverlayClick);
    state.closeBtn.removeEventListener('click', state.onCloseClick);
    if (state.overlay.parentNode) state.overlay.parentNode.removeChild(state.overlay);
    document.body.classList.remove('modal-open');
    document.body.style.overflow = state.prevOverflow;
    var opener = state.opener;
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    if (state.onModalChange) state.onModalChange(false);
  }

  // ---------------------------------------------------------------
  // Upcoming controls controller (DOM): filters, sort, search, show all.
  // ---------------------------------------------------------------
  var SEARCH_DEBOUNCE_MS = 250;

  /**
   * Wires the upcoming-games controls and grid.
   * opts: {getGames() -> Game[] (optional initial list), onChange(state), onModalChange(bool),
   *        today, root (document), debounceMs}.
   * Returns {setGames(games, source), getState(), reset(), render(), destroy()}.
   * The state object persists across setGames() calls.
   */
  function initUpcomingControls(opts) {
    opts = opts || {};
    var doc = opts.root || document;
    var byId = function (id) { return doc.getElementById(id); };
    var grid = byId('games-grid');
    var genreSel = byId('genre-filter');
    var sortSel = byId('sort-order');
    var searchInput = byId('search-input');
    var viewAllBtn = byId('view-all-btn');
    var emptyEl = byId('upcoming-empty');
    var sourceEl = byId('data-source');
    var platformBtns = Array.prototype.slice.call(doc.querySelectorAll('[data-filter="platform"]'));
    var initialCount = cfg().INITIAL_VISIBLE_CARDS || 12;
    var debounceMs = typeof opts.debounceMs === 'number' ? Math.min(opts.debounceMs, 300) : SEARCH_DEBOUNCE_MS;

    var state = { platform: 'ALL', genre: 'ALL', sort: 'asc', search: '', showAll: false };
    var games = [];
    var timer = null;
    var ac = typeof AbortController === 'function' ? new AbortController() : null;
    var listenerOpts = ac ? { signal: ac.signal } : false;
    var destroyed = false;

    function listen(target, type, fn) { if (target) target.addEventListener(type, fn, listenerOpts); }
    function notify() { if (typeof opts.onChange === 'function') opts.onChange(copyState()); }
    function copyState() {
      return { platform: state.platform, genre: state.genre, sort: state.sort, search: state.search, showAll: state.showAll };
    }

    function syncPlatformButtons() {
      platformBtns.forEach(function (b) {
        var active = b.getAttribute('data-value') === state.platform;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    /** Rebuilds genre options from data, keeping the selection when still available. */
    function rebuildGenres() {
      if (!genreSel) return;
      var names = buildGenreOptions(games);
      if (state.genre !== 'ALL' && names.indexOf(state.genre) === -1) state.genre = 'ALL';
      while (genreSel.firstChild) genreSel.removeChild(genreSel.firstChild);
      var all = document.createElement('option');
      all.value = 'ALL';
      all.textContent = 'ALL';
      genreSel.appendChild(all);
      names.forEach(function (n) {
        var o = document.createElement('option');
        o.value = n;
        o.textContent = n;
        genreSel.appendChild(o);
      });
      genreSel.value = state.genre;
    }

    function render() {
      if (destroyed) return;
      var list = sortByRelease(applyFilters(games, state), state.sort);
      var visible = state.showAll ? list.length : initialCount;
      renderGrid(grid, list, {
        visibleCount: visible,
        today: opts.today,
        emptyEl: emptyEl,
        onReset: reset,
        onActivate: function (game, card) {
          openModal(game, card, { onModalChange: opts.onModalChange });
        }
      });
      if (viewAllBtn) {
        var canToggle = list.length > initialCount;
        viewAllBtn.hidden = !canToggle;
        viewAllBtn.textContent = state.showAll ? 'SHOW LESS' : 'VIEW ALL GAMES';
        viewAllBtn.setAttribute('aria-expanded', state.showAll ? 'true' : 'false');
      }
    }

    function reset() {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      state.platform = 'ALL';
      state.genre = 'ALL';
      state.sort = 'asc';
      state.search = '';
      state.showAll = false;
      syncPlatformButtons();
      if (genreSel) genreSel.value = 'ALL';
      if (sortSel) sortSel.value = 'asc';
      if (searchInput) searchInput.value = '';
      render();
      notify();
    }

    function setGames(next, source) {
      if (destroyed) return;
      games = Array.isArray(next) ? next : [];
      if (sourceEl && source) sourceEl.textContent = String(source);
      rebuildGenres();
      render();
    }

    platformBtns.forEach(function (b) {
      listen(b, 'click', function () {
        state.platform = b.getAttribute('data-value') || 'ALL';
        state.showAll = false;
        syncPlatformButtons();
        render();
        notify();
      });
    });
    listen(genreSel, 'change', function () {
      state.genre = genreSel.value || 'ALL';
      state.showAll = false;
      render();
      notify();
    });
    listen(sortSel, 'change', function () {
      state.sort = sortSel.value === 'desc' ? 'desc' : 'asc';
      render();
      notify();
    });
    listen(searchInput, 'input', function () {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        state.search = searchInput.value || '';
        state.showAll = false;
        render();
        notify();
      }, debounceMs);
    });
    listen(viewAllBtn, 'click', function () {
      state.showAll = !state.showAll;
      render();
      notify();
    });

    function destroy() {
      destroyed = true;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (ac) ac.abort();
    }

    syncPlatformButtons();
    if (typeof opts.getGames === 'function') {
      var initial = opts.getGames();
      if (Array.isArray(initial) && initial.length) setGames(initial);
    }

    return { setGames: setGames, getState: copyState, reset: reset, render: render, destroy: destroy };
  }

  // ---------------------------------------------------------------
  // Public API. Later tasks add their functions here.
  // ---------------------------------------------------------------
  var api = {
    resolveUpcoming: resolveUpcoming,
    fetchUpcoming: fetchUpcoming,
    fetchGameDetails: fetchGameDetails,
    buildUpcomingUrl: buildUpcomingUrl,
    applyFilters: applyFilters,
    sortByRelease: sortByRelease,
    buildGenreOptions: buildGenreOptions,
    diffGames: diffGames,
    normalizeGame: normalizeGame,
    groupPlatform: groupPlatform,
    computeStatus: computeStatus,
    daysUntil: daysUntil,
    createCard: createCard,
    renderGrid: renderGrid,
    renderSkeletons: renderSkeletons,
    openModal: openModal,
    closeModal: closeModal,
    initUpcomingControls: initUpcomingControls
  };

  window.GZ.games = window.GZ.games || {};
  for (var key in api) {
    if (Object.prototype.hasOwnProperty.call(api, key)) window.GZ.games[key] = api[key];
  }
})();
