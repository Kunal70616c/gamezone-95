(function () {
  'use strict';
  window.GZ = window.GZ || {};
  window.GZ.CONFIG = {
    API_BASE_URL: '/api',
    REFRESH_INTERVAL_MS: 120000,
    CACHE_TTL_MS: 60000,
    REQUEST_TIMEOUT_MS: 10000,
    INTERACTION_GRACE_MS: 3000,
    INITIAL_VISIBLE_CARDS: 12,
    PAGE_SIZE: 40
  };
})();
