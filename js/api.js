/*
 * api.js - network and cache layer.
 * Classic script (no ES modules): attaches its public functions to window.GZ.api.
 */
(function (global) {
  'use strict';

  var GZ = (global.GZ = global.GZ || {});

  // ---------------------------------------------------------------------
  // ApiError
  // ---------------------------------------------------------------------
  // kind: 'http' (non-2xx), 'timeout', 'network' (fetch rejected), 'parse' (bad JSON), 'abort'.
  class ApiError extends Error {
    constructor(message, details) {
      super(message);
      details = details || {};
      this.name = 'ApiError';
      this.kind = details.kind || 'network';
      this.status = typeof details.status === 'number' ? details.status : null;
      this.url = details.url || null;
      this.cause = details.cause || null;
    }
  }

  // ---------------------------------------------------------------------
  // fetchJson
  // ---------------------------------------------------------------------
  /**
   * GET a URL and parse JSON. Aborts after timeoutMs (default from CONFIG, else 10 s).
   * An optional caller `signal` also aborts the request.
   * Throws ApiError on non-2xx, timeout, network failure, abort or invalid JSON.
   */
  function fetchJson(url, opts) {
    opts = opts || {};
    var cfg = GZ.CONFIG || {};
    var timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : (cfg.REQUEST_TIMEOUT_MS || 10000);
    var controller = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    var external = opts.signal;
    var onExternalAbort = function () { controller.abort(); };
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onExternalAbort, { once: true });
    }

    function cleanup() {
      clearTimeout(timer);
      if (external) external.removeEventListener('abort', onExternalAbort);
    }

    return fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (!res.ok) {
          throw new ApiError('HTTP ' + res.status + ' for request', { kind: 'http', status: res.status, url: url });
        }
        return res.json().catch(function (e) {
          if (controller.signal.aborted) throw e; // handled below as timeout/abort
          throw new ApiError('Invalid JSON in response', { kind: 'parse', url: url, cause: e });
        });
      })
      .then(function (data) { cleanup(); return data; })
      .catch(function (e) {
        cleanup();
        if (e instanceof ApiError) throw e;
        if (timedOut) throw new ApiError('Request timed out after ' + timeoutMs + ' ms', { kind: 'timeout', url: url, cause: e });
        if (controller.signal.aborted) throw new ApiError('Request aborted', { kind: 'abort', url: url, cause: e });
        throw new ApiError('Network error', { kind: 'network', url: url, cause: e });
      });
  }

  // ---------------------------------------------------------------------
  // dedupe
  // ---------------------------------------------------------------------
  // Map of key -> in-flight promise. While a call for `key` is pending, every
  // caller gets the same promise, so `fn` runs once. The entry is removed when the
  // promise settles (success or failure), so the next call runs `fn` again.
  var inFlight = new Map();

  function dedupe(key, fn) {
    if (inFlight.has(key)) return inFlight.get(key);
    var p;
    try {
      p = Promise.resolve(fn());
    } catch (e) {
      p = Promise.reject(e);
    }
    var tracked = p.then(
      function (v) { if (inFlight.get(key) === tracked) inFlight.delete(key); return v; },
      function (e) { if (inFlight.get(key) === tracked) inFlight.delete(key); throw e; }
    );
    inFlight.set(key, tracked);
    return tracked;
  }

  // ---------------------------------------------------------------------
  // Cache
  // ---------------------------------------------------------------------
  // Entries are stored as JSON `{savedAt, value}`. localStorage is preferred. If it
  // is unavailable (privacy mode, file:// restrictions) or full (quota), the entry goes
  // to an in-memory Map so the app keeps working for the current session.
  var memoryCache = new Map();

  function getStorage() {
    try {
      return global.localStorage || null; // property access itself can throw
    } catch (e) {
      return null;
    }
  }

  function isValidEntry(e) {
    return e !== null && typeof e === 'object' && !Array.isArray(e) &&
      typeof e.savedAt === 'number' && isFinite(e.savedAt) && 'value' in e;
  }

  /** Returns `{savedAt, value}` or null. Never throws. Corrupt stored data is removed. */
  function cacheGet(key) {
    var storage = getStorage();
    if (storage) {
      var raw = null;
      try { raw = storage.getItem(key); } catch (e) { raw = null; }
      if (raw !== null && raw !== undefined) {
        var parsed;
        try { parsed = JSON.parse(raw); } catch (e) { parsed = undefined; }
        if (isValidEntry(parsed)) return parsed;
        // Corrupt or wrong shape: remove it and treat as a cache miss.
        try { storage.removeItem(key); } catch (e) { /* ignore */ }
        return null;
      }
    }
    return memoryCache.has(key) ? memoryCache.get(key) : null;
  }

  /** Stores `value` with the current time. Returns the entry. Never throws. */
  function cacheSet(key, value) {
    var entry = { savedAt: Date.now(), value: value };
    var storage = getStorage();
    if (storage) {
      try {
        storage.setItem(key, JSON.stringify(entry));
        memoryCache.delete(key); // storage now holds the newest copy
        return entry;
      } catch (e) {
        // Quota exceeded, access denied or value not serializable: use memory below.
      }
    }
    memoryCache.set(key, entry);
    return entry;
  }

  /** True when the entry is younger than ttlMs. A missing entry is never fresh. */
  function isFresh(entry, ttlMs, now) {
    if (!isValidEntry(entry)) return false;
    var t = typeof now === 'number' ? now : Date.now();
    return (t - entry.savedAt) < ttlMs;
  }

  // ---------------------------------------------------------------------
  // HTML escaping
  // ---------------------------------------------------------------------
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  // Single pass, so "&amp;lt;" becomes "&lt;" (not "<"), making it the exact inverse of escapeHtml.
  function unescapeHtml(s) {
    return String(s == null ? '' : s).replace(/&(amp|lt|gt|quot|#39);/g, function (m, name) {
      switch (name) {
        case 'amp': return '&';
        case 'lt': return '<';
        case 'gt': return '>';
        case 'quot': return '"';
        default: return "'";
      }
    });
  }

  GZ.api = {
    ApiError: ApiError,
    fetchJson: fetchJson,
    dedupe: dedupe,
    cacheGet: cacheGet,
    cacheSet: cacheSet,
    isFresh: isFresh,
    escapeHtml: escapeHtml,
    unescapeHtml: unescapeHtml
  };
})(window);
