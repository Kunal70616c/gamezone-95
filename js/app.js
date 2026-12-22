/* GAMEZONE_95 app bootstrap. Classic script; runs on DOMContentLoaded.
 * Wires shell, loaders, interaction tracker, upcoming-games controls and the sales dashboard.
 * Requirements 1.6, 4.1, 4.8, 4.10, 11.1, 17.3, 17.6, 17.7.
 * Exposes window.GZ.app = { startRefresh, getContext } so the refresh wiring (task 12.2) can plug in. */
(function () {
  'use strict';

  window.GZ = window.GZ || {};

  var SALES_CACHE_KEY = 'gz95:sales';
  var SKELETON_COUNT = 6;

  var ctx = {
    destroyShell: null,
    tracker: null,
    controls: null,
    upcomingLoader: null,
    salesLoader: null,
    refreshManager: null, // set by startRefresh (task 12.2)
    games: [],
    source: null
  };
  var tornDown = false;
  var refreshAbort = null; // removes the REFRESH NOW click listener on teardown

  function byId(id) { return document.getElementById(id); }

  function hasApiKey() {
    var cfg = window.GZ.CONFIG || {};
    return typeof cfg.RAWG_API_KEY === 'string' && cfg.RAWG_API_KEY.trim() !== '';
  }

  function errText(e, fallback) {
    return e && e.message ? String(e.message) : fallback;
  }

  /* Notice below the upcoming controls (textContent only). */
  function setUpcomingNotice(text) {
    var el = byId('upcoming-message');
    if (!el) return;
    if (text) {
      el.textContent = text;
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  function noKeyNotice() {
    return 'NO RAWG API KEY CONFIGURED. SHOWING SAMPLE DATA. SEE README.md (SETUP: RAWG API KEY) TO ENABLE LIVE RELEASES.';
  }

  function applyUpcoming(res, skipRender) {
    ctx.games = res.games;
    ctx.source = res.source;
    if (ctx.controls && !skipRender) ctx.controls.setGames(res.games, res.source);
    if (window.GZ.shell && window.GZ.shell.setLastUpdate) window.GZ.shell.setLastUpdate(new Date());
    var stamp = byId('last-updated');
    if (stamp && window.GZ.shell) stamp.textContent = window.GZ.shell.formatTimestamp(new Date());
    if (!hasApiKey()) setUpcomingNotice(noKeyNotice());
    else if (res.source === 'SAMPLE') setUpcomingNotice('LIVE DATA UNAVAILABLE. SHOWING SAMPLE DATA.');
    else if (res.source === 'CACHED') setUpcomingNotice('LIVE DATA UNAVAILABLE. SHOWING CACHED DATA.');
    else setUpcomingNotice('');
  }

  function loadUpcoming() {
    var loader = ctx.upcomingLoader;
    var grid = byId('games-grid');
    if (loader) loader.show();
    if (grid && window.GZ.loader) window.GZ.loader.renderSkeletons(grid, SKELETON_COUNT);
    if (loader) loader.stage('fetch-upcoming');

    return window.GZ.games.fetchUpcoming().then(function (res) {
      if (tornDown) return;
      if (grid && window.GZ.loader) window.GZ.loader.clearSkeletons(grid);
      applyUpcoming(res);
      if (loader) loader.stage('done');
    }).catch(function (e) {
      if (tornDown) return;
      if (grid && window.GZ.loader) window.GZ.loader.clearSkeletons(grid);
      if (loader) loader.error(errText(e, 'DATABASE CONNECTION FAILED.'), loadUpcoming);
    });
  }

  function readCachedSales() {
    var entry = window.GZ.api.cacheGet(SALES_CACHE_KEY);
    return entry && entry.value && Array.isArray(entry.value.games) ? entry.value : null;
  }

  function loadSales() {
    var D = window.GZ.dashboard;
    var loader = ctx.salesLoader;
    D.hideSalesError();
    if (loader) { loader.show(); loader.stage('update-sales'); }

    return D.loadSalesData().then(function (data) {
      window.GZ.api.cacheSet(SALES_CACHE_KEY, data); // Req 8.4
      return data;
    }).catch(function (e) {
      var cached = readCachedSales();
      if (cached) return cached;
      throw e;
    }).then(function (data) {
      if (tornDown) return;
      D.initDashboard(data);
      if (loader) loader.stage('done');
    }, function (e) {
      if (tornDown) return;
      if (loader) loader.hide();
      D.showSalesError('SALES DATABASE FAILED TO LOAD. ' + errText(e, ''), loadSales);
    });
  }

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function isOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  /* True when the new list differs from what is on screen (ids, content or source label). */
  function hasChanges(prevGames, prevSource, res) {
    if (prevSource !== res.source) return true;
    var d = window.GZ.games.diffGames(prevGames || [], res.games || []);
    return d.added.length > 0 || d.removed.length > 0 || d.changed.length > 0;
  }

  /* Creates and starts the auto-refresh manager (Req 11.3-11.5, 11.9, 11.13, 12.5-12.11, 13.1, 13.2, 14.7). */
  function startRefresh() {
    var GZ = window.GZ;
    if (ctx.refreshManager || tornDown || !GZ.refresh || !GZ.games) return ctx.refreshManager;

    var cfg = GZ.CONFIG || {};
    var countdownEl = byId('refresh-countdown');
    var pausedEl = byId('paused-indicator');
    var btn = byId('refresh-btn');
    var loader = ctx.upcomingLoader;

    function secs(ms) { return Math.max(0, Math.ceil(ms / 1000)); }

    refreshAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;

    var manager = GZ.refresh.createRefreshManager({
      intervalMs: cfg.REFRESH_INTERVAL_MS,
      isInteracting: function () { return ctx.tracker.isInteracting(); },

      // Network step. Runs only when the manager's gates are open (see refresh.js):
      //  - hidden tab or active interaction: countdown is frozen ("pause"), so no fetch starts;
      //  - interaction while the countdown hits zero: the fetch is postponed until it ends;
      //  - result arriving mid-interaction: held as pendingUpdate and applied afterwards.
      doRefresh: function () {
        if (isOffline()) {
          // Offline: skip the request and keep the current data. The interval restarts.
          return Promise.resolve({ changed: false, data: null, skipped: true });
        }
        // Background option: the loader stays hidden while the user is interacting (Req 14.7).
        if (loader) {
          loader.show({ background: true });
          loader.stage('fetch-upcoming');
        }
        var prevGames = ctx.games;
        var prevSource = ctx.source;
        return GZ.games.fetchUpcoming({ force: true }).then(function (res) {
          if (loader) loader.stage('done');
          return { changed: hasChanges(prevGames, prevSource, res), data: res };
        }, function (e) {
          if (loader) loader.hide(); // the error goes to the non-blocking line instead
          throw e;
        });
      },

      // Called every tick (and on visibility/interaction changes): countdown and PAUSED label.
      onTick: function (s) {
        var paused = s.phase === 'paused' || s.phase === 'fetchingHeld';
        setText(countdownEl, String(s.phase === 'fetching' || s.phase === 'fetchingHeld' ? 0 : secs(s.remainingMs)));
        if (pausedEl) {
          pausedEl.hidden = !paused;
          if (paused) {
            // Show how long remains. Frozen while hidden/interacting; 0 means a refresh is waiting.
            setText(pausedEl, 'PAUSED (' + secs(s.remainingMs) + 's)');
          }
        }
      },

      onStateChange: function (s) {
        if (btn) btn.disabled = !!s.inFlight; // a request in flight is never duplicated
      },

      // Deferred-update logic lives in the manager: while interacting the result waits in
      // pendingUpdate, and this callback only runs once interaction has ended.
      onApply: function (result) {
        if (tornDown || !result || !result.data) return; // skipped (offline) refresh
        if (result.changed) {
          applyUpcoming(result.data);
        } else {
          // Nothing changed: keep the DOM untouched, refresh timestamps and notice only.
          applyUpcoming(result.data, true);
        }
      },

      // Failure keeps the displayed games and shows a non-blocking line (Req 12.9).
      onError: function (e) {
        if (tornDown) return;
        var mins = Math.round((cfg.REFRESH_INTERVAL_MS || 120000) / 1000);
        setUpcomingNotice('REFRESH FAILED' + (e && e.message ? ' (' + e.message + ')' : '') +
          '. SHOWING PREVIOUS DATA. RETRYING IN ' + mins + 's.');
      }
    });

    if (btn) {
      btn.addEventListener('click', function () { manager.refreshNow(); },
        refreshAbort ? { signal: refreshAbort.signal } : undefined);
    }

    ctx.refreshManager = manager; // tracker.onChange now forwards to notifyInteractionChange
    manager.start();
    return manager;
  }

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    try { if (ctx.refreshManager) ctx.refreshManager.stop(); } catch (e) { /* ignore */ }
    try { if (refreshAbort) refreshAbort.abort(); } catch (e) { /* ignore */ }
    try { if (ctx.controls) ctx.controls.destroy(); } catch (e) { /* ignore */ }
    try { if (ctx.tracker) ctx.tracker.destroy(); } catch (e) { /* ignore */ }
    try { if (window.GZ.dashboard) window.GZ.dashboard.destroyDashboard(); } catch (e) { /* ignore */ }
    try { if (ctx.destroyShell) ctx.destroyShell(); } catch (e) { /* ignore */ }
  }

  function init() {
    var GZ = window.GZ;

    ctx.destroyShell = GZ.shell.init();

    // Interactive_Area: the upcoming section (controls and grid). Fall back to <main>.
    var area = byId('upcoming') || byId('main') || document.body;
    ctx.tracker = GZ.interactions.createInteractionTracker(area, {
      onChange: function () {
        if (ctx.refreshManager && ctx.refreshManager.notifyInteractionChange) {
          ctx.refreshManager.notifyInteractionChange();
        }
      }
    });
    var isInteracting = function () { return ctx.tracker.isInteracting(); };

    var upEl = byId('upcoming-loader');
    var salesEl = byId('sales-loader');
    if (upEl) ctx.upcomingLoader = GZ.loader.createLoader(upEl, { isInteracting: isInteracting });
    if (salesEl) ctx.salesLoader = GZ.loader.createLoader(salesEl, { isInteracting: isInteracting });

    ctx.controls = GZ.games.initUpcomingControls({
      onModalChange: function (open) { ctx.tracker.setModal(open); }
    });

    if (!hasApiKey()) setUpcomingNotice(noKeyNotice());

    loadUpcoming();
    loadSales();
    startRefresh();

    window.addEventListener('pagehide', teardown);
  }

  window.GZ.app = {
    startRefresh: startRefresh,
    loadUpcoming: loadUpcoming,
    loadSales: loadSales,
    teardown: teardown,
    getContext: function () { return ctx; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
