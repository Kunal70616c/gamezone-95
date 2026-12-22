/*
 * Page shell (GZ.shell): header clock/date, ONLINE/OFFLINE indicator,
 * smooth-scroll navigation, mobile menu, and footer status/sources/update time.
 *
 * init() returns destroy(), which clears the interval and removes all listeners.
 */
(function () {
  'use strict';
  window.GZ = window.GZ || {};

  var DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function formatClock(d) {
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function formatDate(d) {
    return DAYS[d.getDay()] + ' ' + pad(d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatTimestamp(ts) {
    var d = ts instanceof Date ? ts : new Date(ts);
    if (isNaN(d.getTime())) return '--';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + formatClock(d);
  }

  function byId(id) { return document.getElementById(id); }

  function setText(id, text) {
    var el = byId(id);
    if (el) el.textContent = text;
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /** Sets the LAST DATABASE UPDATE footer value. Accepts a Date, ms number or date string. */
  function setLastUpdate(ts) {
    setText('last-database-update', ts == null ? '--' : formatTimestamp(ts));
  }

  function init() {
    var controller = new AbortController();
    var signal = controller.signal;
    var timer = null;

    // Clock and date
    function tick() {
      var now = new Date();
      setText('clock', formatClock(now));
      setText('date', formatDate(now));
    }
    tick();
    timer = setInterval(tick, 1000);

    // Online / offline indicator (header and footer)
    function renderOnline() {
      var online = navigator.onLine !== false;
      var indicator = byId('status-indicator');
      if (indicator) indicator.setAttribute('data-online', online ? 'true' : 'false');
      var label = online ? 'ONLINE' : 'OFFLINE';
      setText('status-text', label);
      setText('footer-status', label);
    }
    renderOnline();
    window.addEventListener('online', renderOnline, { signal: signal });
    window.addEventListener('offline', renderOnline, { signal: signal });

    // Mobile menu
    var toggle = byId('menu-toggle');
    var nav = byId('site-nav');
    function setMenu(open) {
      if (!toggle) return;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (nav) nav.classList.toggle('is-open', open);
    }
    if (toggle) {
      toggle.addEventListener('click', function () {
        setMenu(toggle.getAttribute('aria-expanded') !== 'true');
      }, { signal: signal });
    }

    // Smooth-scroll navigation for in-page links; also closes the mobile menu
    document.addEventListener('click', function (e) {
      var link = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!link) return;
      var href = link.getAttribute('href');
      if (!href || href.length < 2) return;
      var target = null;
      try { target = document.getElementById(decodeURIComponent(href.slice(1))); } catch (err) { target = null; }
      if (nav && nav.contains(link)) setMenu(false);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      try {
        if (window.history && window.history.pushState) window.history.pushState(null, '', href);
      } catch (err2) { /* file:// or sandboxed contexts may reject this */ }
    }, { signal: signal });

    // Footer: sales source name, copyright year
    var meta = window.GZ_SALES_DATA && window.GZ_SALES_DATA.meta;
    if (meta && typeof meta.name === 'string' && meta.name) {
      setText('footer-sales-source', meta.name);
      setText('sales-source', meta.name);
    }
    setText('copyright-year', String(new Date().getFullYear()));

    return function destroy() {
      if (timer !== null) { clearInterval(timer); timer = null; }
      controller.abort();
    };
  }

  window.GZ.shell = {
    init: init,
    setLastUpdate: setLastUpdate,
    formatClock: formatClock,
    formatDate: formatDate,
    formatTimestamp: formatTimestamp
  };
})();
