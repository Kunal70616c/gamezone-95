/* GAMEZONE_95 - sales analytics.
 * Classic script. Attaches public functions to window.GZ.dashboard.
 * Pure statistics functions come first (no DOM access). Later tasks add
 * DOM and chart code above the "Public API" section and register it there.
 * Sales figures are never generated or altered: entries are returned as-is.
 */
(function () {
  'use strict';
  window.GZ = window.GZ || {};

  // ---------------------------------------------------------------
  // Pure statistics helpers
  // ---------------------------------------------------------------

  /** True when the entry has a usable numeric global sales value. */
  function hasSales(entry) {
    return !!entry && typeof entry.globalSales === 'number' && isFinite(entry.globalSales);
  }

  function asList(sales) {
    return Array.isArray(sales) ? sales : [];
  }

  /**
   * The n entries with the highest global sales, descending.
   * Entries with a missing sales value are excluded. Entries are not copied.
   */
  function topN(sales, n) {
    var count = Math.max(0, Math.floor(Number(n)) || 0);
    return asList(sales)
      .filter(hasSales)
      .map(function (entry, index) { return { entry: entry, index: index }; })
      .sort(function (a, b) {
        return (b.entry.globalSales - a.entry.globalSales) || (a.index - b.index);
      })
      .slice(0, count)
      .map(function (item) { return item.entry; });
  }

  /** Number of entries in the dataset. */
  function gamesTracked(sales) {
    return asList(sales).length;
  }

  /** Sum of global sales over entries that have a numeric value (millions). */
  function totalUnits(sales) {
    var total = 0;
    asList(sales).forEach(function (entry) {
      if (hasSales(entry)) total += entry.globalSales;
    });
    return total;
  }

  /** Entry with the highest global sales, or null when none has a value. */
  function bestSeller(sales) {
    var best = null;
    asList(sales).forEach(function (entry) {
      if (hasSales(entry) && (best === null || entry.globalSales > best.globalSales)) {
        best = entry;
      }
    });
    return best;
  }

  /** Map (plain object) of platform name to summed global sales. */
  function salesByPlatform(sales) {
    var result = {};
    asList(sales).forEach(function (entry) {
      if (!hasSales(entry)) return;
      var platform = typeof entry.platform === 'string' && entry.platform ? entry.platform : 'Unknown';
      result[platform] = (result[platform] || 0) + entry.globalSales;
    });
    return result;
  }

  /**
   * Default franchise rules. Each rule: { name, keywords: [lowercase substrings] }.
   * A title matches a rule when it contains any keyword (case-insensitive).
   */
  var FRANCHISE_RULES = [
    { name: 'Mario', keywords: ['mario'] },
    { name: 'Pokemon', keywords: ['pokemon', 'pokémon'] },
    { name: 'Call of Duty', keywords: ['call of duty'] },
    { name: 'Grand Theft Auto', keywords: ['grand theft auto', 'gta'] },
    { name: 'Wii', keywords: ['wii'] },
    { name: 'Zelda', keywords: ['zelda'] },
    { name: 'Tetris', keywords: ['tetris'] },
    { name: 'FIFA', keywords: ['fifa'] },
    { name: 'Gran Turismo', keywords: ['gran turismo'] },
    { name: 'Halo', keywords: ['halo'] },
    { name: 'Final Fantasy', keywords: ['final fantasy'] },
    { name: 'Donkey Kong', keywords: ['donkey kong'] },
    { name: 'Sonic', keywords: ['sonic'] },
    { name: 'Assassin\'s Creed', keywords: ['assassin'] },
    { name: 'Battlefield', keywords: ['battlefield'] },
    { name: 'Madden', keywords: ['madden'] },
    { name: 'The Sims', keywords: ['sims'] },
    { name: 'Kinect', keywords: ['kinect'] },
    { name: 'Animal Crossing', keywords: ['animal crossing'] },
    { name: 'Need for Speed', keywords: ['need for speed'] }
  ];

  function ruleMatches(rule, title) {
    if (!rule || typeof title !== 'string') return false;
    var lower = title.toLowerCase();
    var keywords = Array.isArray(rule.keywords) ? rule.keywords : [];
    for (var i = 0; i < keywords.length; i++) {
      var k = keywords[i];
      if (typeof k === 'string' && k && lower.indexOf(k.toLowerCase()) !== -1) return true;
    }
    return false;
  }

  /**
   * Summed sales per franchise, descending.
   * Returns [{ name, total, count }] for rules with at least one matching entry.
   * Each rule sums every entry whose title matches it. Defaults to FRANCHISE_RULES.
   */
  function franchiseTotals(sales, rules) {
    var ruleList = Array.isArray(rules) ? rules : FRANCHISE_RULES;
    var list = asList(sales);
    var result = [];
    ruleList.forEach(function (rule) {
      var total = 0;
      var count = 0;
      list.forEach(function (entry) {
        if (hasSales(entry) && ruleMatches(rule, entry.title)) {
          total += entry.globalSales;
          count++;
        }
      });
      if (count > 0) result.push({ name: rule.name, total: total, count: count });
    });
    return result
      .map(function (item, index) { return { item: item, index: index }; })
      .sort(function (a, b) { return (b.item.total - a.item.total) || (a.index - b.index); })
      .map(function (x) { return x.item; });
  }

  /** Tooltip text with title, platform and sales in millions of units. */
  function formatTooltip(entry) {
    var e = entry || {};
    var title = e.title != null ? String(e.title) : 'Unknown';
    var platform = e.platform != null ? String(e.platform) : 'Unknown';
    var sales = hasSales(e) ? e.globalSales.toFixed(2) + ' million units' : 'no sales data';
    return title + ' | ' + platform + ' | ' + sales;
  }

  // ---------------------------------------------------------------
  // Data loading
  // ---------------------------------------------------------------

  /**
   * Reads and validates window.GZ_SALES_DATA (set by data/game-sales.js).
   * Resolves with the dataset { meta, games }; rejects with an Error when
   * the data is missing or malformed.
   */
  function loadSalesData() {
    var data = window.GZ_SALES_DATA;
    if (data === undefined || data === null) {
      return Promise.reject(new Error('Sales data is missing: window.GZ_SALES_DATA is not defined. Check that data/game-sales.js loaded.'));
    }
    if (typeof data !== 'object' || !Array.isArray(data.games)) {
      return Promise.reject(new Error('Sales data is malformed: expected an object with a "games" array.'));
    }
    for (var i = 0; i < data.games.length; i++) {
      var g = data.games[i];
      if (!g || typeof g !== 'object' || typeof g.title !== 'string' || !g.title) {
        return Promise.reject(new Error('Sales data is malformed: entry ' + i + ' has no title.'));
      }
      if (g.globalSales !== undefined && g.globalSales !== null &&
          (typeof g.globalSales !== 'number' || !isFinite(g.globalSales))) {
        return Promise.reject(new Error('Sales data is malformed: entry ' + i + ' has a non-numeric globalSales.'));
      }
    }
    return Promise.resolve(data);
  }

  // ---------------------------------------------------------------
  // DOM and charts
  // ---------------------------------------------------------------
  var COLORS = ['#b44dff', '#00f0ff', '#ff2bd6'];
  var GRID_COLOR = 'rgba(0, 240, 255, 0.18)';
  var TEXT_COLOR = '#c9c9ff';
  var BG_COLOR = '#0a0a1a';
  var VALID_TOP_N = [10, 15, 20];
  var DEFAULT_TOP_N = 10;

  var state = {
    data: null,
    topN: DEFAULT_TOP_N,
    charts: { top: null, platform: null },
    controller: null,
    rafIds: []
  };

  function byId(id) { return document.getElementById(id); }

  function setText(id, text) {
    var el = byId(id);
    if (el) el.textContent = text;
    return el;
  }

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function chartAvailable() {
    return typeof window.Chart === 'function' || (typeof window.Chart === 'object' && window.Chart !== null);
  }

  function formatNumber(value, decimals) {
    var d = decimals || 0;
    return Number(value).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  /**
   * Counts an element's text up from 0 to target. With prefers-reduced-motion
   * (or a non-positive duration) the final value is written immediately.
   * Options: { duration (ms, default 1000), decimals (default 0) }.
   */
  function animateCount(el, target, options) {
    if (!el) return;
    var opts = options || {};
    var decimals = opts.decimals || 0;
    var duration = opts.duration != null ? opts.duration : 1000;
    var end = Number(target);
    if (!isFinite(end)) end = 0;

    if (el._gzRaf && window.cancelAnimationFrame) window.cancelAnimationFrame(el._gzRaf);
    el._gzRaf = 0;
    el.setAttribute('data-count', String(end));

    if (prefersReducedMotion() || duration <= 0 || typeof window.requestAnimationFrame !== 'function') {
      el.textContent = formatNumber(end, decimals);
      return;
    }

    var start = null;
    function frame(ts) {
      if (start === null) start = ts;
      var t = Math.min(1, (ts - start) / duration);
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = formatNumber(end * eased, decimals);
      if (t < 1) {
        el._gzRaf = window.requestAnimationFrame(frame);
      } else {
        el._gzRaf = 0;
        el.textContent = formatNumber(end, decimals);
      }
    }
    el.textContent = formatNumber(0, decimals);
    el._gzRaf = window.requestAnimationFrame(frame);
  }

  /** Fills the stat panels, franchise list and dataset source notice. */
  function renderStats(data) {
    var games = asList(data && data.games);
    var meta = (data && data.meta) || {};

    animateCount(byId('stat-games-tracked'), gamesTracked(games));
    animateCount(byId('stat-total-units'), totalUnits(games), { decimals: 1 });
    animateCount(byId('stat-games-count'), games.length);

    var best = bestSeller(games);
    setText('stat-best-seller', best
      ? best.title + ' (' + formatNumber(best.globalSales, 2) + 'M)'
      : '--');

    var list = byId('franchise-list');
    if (list) {
      list.textContent = '';
      franchiseTotals(games).slice(0, 10).forEach(function (f) {
        var li = document.createElement('li');
        li.textContent = f.name + ': ' + formatNumber(f.total, 1) + 'M';
        list.appendChild(li);
      });
    }

    if (meta.name) {
      setText('sales-source', String(meta.name));
      setText('footer-sales-source', String(meta.name));
    }
    setText('sales-notice', 'Historical sales figures are estimates and may be incomplete.' +
      (meta.note ? ' ' + String(meta.note) : ''));
  }

  function destroyChart(key) {
    var chart = state.charts[key];
    if (chart && typeof chart.destroy === 'function') {
      try { chart.destroy(); } catch (e) { /* ignore */ }
    }
    state.charts[key] = null;
  }

  /** Destroys every Chart.js instance created by this module. */
  function destroyCharts() {
    destroyChart('top');
    destroyChart('platform');
  }

  function barColors(count) {
    var out = [];
    for (var i = 0; i < count; i++) out.push(COLORS[i % COLORS.length]);
    return out;
  }

  function baseOptions(horizontal, animate) {
    var axis = {
      grid: { color: GRID_COLOR, lineWidth: 1 },
      border: { color: COLORS[1] },
      ticks: { color: TEXT_COLOR, font: { family: 'monospace' } }
    };
    return {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: horizontal ? 'y' : 'x',
      animation: animate ? { duration: 900, easing: 'easeOutQuart' } : false,
      scales: { x: axis, y: axis },
      plugins: { legend: { display: false } }
    };
  }

  // Paints a dark background behind the chart area.
  var backgroundPlugin = {
    id: 'gzBackground',
    beforeDraw: function (chart) {
      var ctx = chart.ctx;
      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = BG_COLOR;
      ctx.fillRect(0, 0, chart.width, chart.height);
      ctx.restore();
    }
  };

  function getContext(id) {
    var canvas = byId(id);
    return canvas && canvas.getContext ? canvas : null;
  }

  /** Renders (or re-renders) the neon top-N bar chart. Returns the chart or null. */
  function renderTopChart(n) {
    var count = VALID_TOP_N.indexOf(Number(n)) !== -1 ? Number(n) : DEFAULT_TOP_N;
    state.topN = count;
    destroyChart('top');
    if (!chartAvailable() || !state.data) return null;
    var canvas = getContext('top-chart');
    if (!canvas) return null;

    var entries = topN(state.data.games, count);
    var options = baseOptions(true, !prefersReducedMotion());
    options.plugins.tooltip = {
      backgroundColor: '#12122e',
      borderColor: COLORS[2],
      borderWidth: 1,
      titleColor: COLORS[1],
      bodyColor: '#ffffff',
      displayColors: false,
      callbacks: {
        title: function () { return ''; },
        label: function (item) { return formatTooltip(entries[item.dataIndex]); }
      }
    };
    options.scales.x.title = { display: true, text: 'GLOBAL SALES (MILLIONS)', color: TEXT_COLOR };

    state.charts.top = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: entries.map(function (e) { return e.title; }),
        datasets: [{
          label: 'Global sales (millions)',
          data: entries.map(function (e) { return e.globalSales; }),
          backgroundColor: barColors(entries.length),
          borderColor: barColors(entries.length),
          borderWidth: 1
        }]
      },
      options: options,
      plugins: [backgroundPlugin]
    });
    return state.charts.top;
  }

  /** Renders the platform totals chart. Returns the chart or null. */
  function renderPlatformChart() {
    destroyChart('platform');
    if (!chartAvailable() || !state.data) return null;
    var canvas = getContext('platform-chart');
    if (!canvas) return null;

    var totals = salesByPlatform(state.data.games);
    var names = Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; });
    var options = baseOptions(false, !prefersReducedMotion());
    options.plugins.tooltip = {
      backgroundColor: '#12122e',
      borderColor: COLORS[2],
      borderWidth: 1,
      titleColor: COLORS[1],
      bodyColor: '#ffffff',
      displayColors: false,
      callbacks: {
        label: function (item) { return formatNumber(item.parsed.y, 2) + ' million units'; }
      }
    };
    options.scales.y.title = { display: true, text: 'MILLIONS OF UNITS', color: TEXT_COLOR };

    state.charts.platform = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: names,
        datasets: [{
          label: 'Sales by platform (millions)',
          data: names.map(function (p) { return totals[p]; }),
          backgroundColor: barColors(names.length),
          borderColor: barColors(names.length),
          borderWidth: 1
        }]
      },
      options: options,
      plugins: [backgroundPlugin]
    });
    return state.charts.platform;
  }

  /** Updates active state and aria-pressed on the TOP N buttons. */
  function setActiveTopN(n) {
    var buttons = document.querySelectorAll('[data-top-n]');
    for (var i = 0; i < buttons.length; i++) {
      var active = Number(buttons[i].getAttribute('data-top-n')) === n;
      buttons[i].classList.toggle('is-active', active);
      buttons[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  /** Binds the TOP 10/15/20 buttons. Safe to call repeatedly. */
  function initTopControls() {
    if (state.controller) state.controller.abort();
    state.controller = typeof AbortController === 'function' ? new AbortController() : null;
    var buttons = document.querySelectorAll('[data-top-n]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function (event) {
        var n = Number(event.currentTarget.getAttribute('data-top-n'));
        if (VALID_TOP_N.indexOf(n) === -1) return;
        setActiveTopN(n);
        renderTopChart(n);
      }, state.controller ? { signal: state.controller.signal } : false);
    }
    setActiveTopN(state.topN);
  }

  // ---------------------------------------------------------------
  // Error and fallback states
  // ---------------------------------------------------------------
  var retryController = null;

  /**
   * Shows the sales error panel (#sales-error) with a RETRY button
   * (#sales-retry-btn). msg is written as text, never as HTML. onRetry is
   * called once per click. Returns the panel element or null.
   */
  function showSalesError(msg, onRetry) {
    var panel = byId('sales-error');
    if (!panel) return null;
    var loader = byId('sales-loader');
    if (loader) loader.hidden = true;

    var text = panel.querySelector('.error-message');
    if (!text) {
      text = document.createElement('p');
      text.className = 'error-message';
      panel.insertBefore(text, panel.firstChild);
    }
    text.textContent = msg != null && String(msg) !== '' ? String(msg) : 'SALES DATABASE FAILED TO LOAD.';

    var btn = byId('sales-retry-btn');
    if (btn) {
      if (retryController) retryController.abort();
      retryController = typeof AbortController === 'function' ? new AbortController() : null;
      btn.addEventListener('click', function () {
        if (typeof onRetry === 'function') onRetry();
      }, retryController ? { signal: retryController.signal } : false);
    }
    panel.hidden = false;
    return panel;
  }

  /** Hides the sales error panel. */
  function hideSalesError() {
    var panel = byId('sales-error');
    if (panel) panel.hidden = true;
    if (retryController) retryController.abort();
    retryController = null;
  }

  function appendCell(row, tag, text) {
    var cell = document.createElement(tag);
    cell.textContent = text;
    row.appendChild(cell);
    return cell;
  }

  /**
   * Renders a text table of the top n games into #sales-table-fallback.
   * Used when Chart.js is unavailable; includes an error note in that case.
   * All text is set via textContent. Returns the container or null.
   */
  function renderTableFallback(data, n) {
    var box = byId('sales-table-fallback');
    if (!box) return null;
    var games = asList(data && data.games);
    var count = VALID_TOP_N.indexOf(Number(n)) !== -1 ? Number(n) : DEFAULT_TOP_N;
    box.textContent = '';

    if (!chartAvailable()) {
      var note = document.createElement('p');
      note.className = 'error-message';
      note.setAttribute('role', 'alert');
      note.textContent = 'CHARTS UNAVAILABLE: the chart library failed to load. Showing a table instead.';
      box.appendChild(note);
    }

    var table = document.createElement('table');
    var caption = document.createElement('caption');
    caption.textContent = 'Top ' + count + ' best-selling games (millions of units)';
    table.appendChild(caption);
    var head = document.createElement('tr');
    ['RANK', 'TITLE', 'PLATFORM', 'GLOBAL SALES (M)'].forEach(function (label) {
      var th = appendCell(head, 'th', label);
      th.setAttribute('scope', 'col');
    });
    var thead = document.createElement('thead');
    thead.appendChild(head);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    topN(games, count).forEach(function (entry, i) {
      var tr = document.createElement('tr');
      appendCell(tr, 'td', String(i + 1));
      appendCell(tr, 'td', String(entry.title));
      appendCell(tr, 'td', entry.platform != null ? String(entry.platform) : 'Unknown');
      appendCell(tr, 'td', formatNumber(entry.globalSales, 2));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    box.appendChild(table);
    box.hidden = false;
    return box;
  }

  /**
   * Renders the whole sales section from a validated dataset.
   * Returns true when charts were drawn, false when Chart.js is missing
   * (the table fallback is handled separately).
   */
  function initDashboard(data) {
    destroyCharts();
    state.data = data || { games: [] };
    state.topN = DEFAULT_TOP_N;
    renderStats(state.data);
    initTopControls();
    if (!chartAvailable()) {
      renderTableFallback(state.data, DEFAULT_TOP_N);
      return false;
    }
    var fallback = byId('sales-table-fallback');
    if (fallback) { fallback.textContent = ''; fallback.hidden = true; }
    renderTopChart(DEFAULT_TOP_N);
    renderPlatformChart();
    return true;
  }

  /** Destroys charts and removes control listeners (use on teardown). */
  function destroyDashboard() {
    destroyCharts();
    if (state.controller) state.controller.abort();
    state.controller = null;
    hideSalesError();
  }

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------
  var api = {
    renderStats: renderStats,
    animateCount: animateCount,
    renderTopChart: renderTopChart,
    renderPlatformChart: renderPlatformChart,
    destroyCharts: destroyCharts,
    initDashboard: initDashboard,
    destroyDashboard: destroyDashboard,
    showSalesError: showSalesError,
    hideSalesError: hideSalesError,
    renderTableFallback: renderTableFallback,
    topN: topN,
    gamesTracked: gamesTracked,
    totalUnits: totalUnits,
    bestSeller: bestSeller,
    salesByPlatform: salesByPlatform,
    franchiseTotals: franchiseTotals,
    FRANCHISE_RULES: FRANCHISE_RULES,
    formatTooltip: formatTooltip,
    loadSalesData: loadSalesData
  };

  window.GZ.dashboard = api;
}());
