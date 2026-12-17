(function (window) {
  'use strict';

  var DEFAULT_RENDER_API_BASE = 'https://education1-b10w.onrender.com';
  var SESSION_STORAGE_KEY = 'jangaon_portal_session_id';

  function isLocalHostname(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  }

  function resolveInitialApiBase() {
    if (typeof window === 'undefined') return '';
    if (window.PORTAL_API_BASE && String(window.PORTAL_API_BASE).trim()) {
      return String(window.PORTAL_API_BASE).trim().replace(/\/+$/, '');
    }
    var host = (window.location && window.location.hostname) ? window.location.hostname.toLowerCase() : '';
    if (isLocalHostname(host)) {
      return '';
    }
    return DEFAULT_RENDER_API_BASE;
  }

  window.PORTAL_API_BASE = resolveInitialApiBase();

  window.getPortalApiBase = function getPortalApiBase() {
    return String(window.PORTAL_API_BASE || '').trim().replace(/\/+$/, '');
  };

  window.portalApiUrl = function portalApiUrl(path) {
    if (!path) return window.getPortalApiBase();
    if (/^https?:\/\//i.test(path)) return path;
    var base = window.getPortalApiBase();
    var normalizedPath = path.charAt(0) === '/' ? path : '/' + path;
    return base ? base + normalizedPath : normalizedPath;
  };

  window.portalAuth = {
    getSessionId: function () {
      try {
        return window.localStorage.getItem(SESSION_STORAGE_KEY) || window.sessionStorage.getItem(SESSION_STORAGE_KEY) || null;
      } catch (_) {
        return null;
      }
    },
    setSessionId: function (sessionId) {
      if (!sessionId) return;
      try {
        window.localStorage.setItem(SESSION_STORAGE_KEY, String(sessionId));
      } catch (_) {}
      try {
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, String(sessionId));
      } catch (_) {}
    },
    clearSessionId: function () {
      try { window.localStorage.removeItem(SESSION_STORAGE_KEY); } catch (_) {}
      try { window.sessionStorage.removeItem(SESSION_STORAGE_KEY); } catch (_) {}
    }
  };

  /**
   * Shared resilient API client across app.js and all dashboard modules:
   * - Targets Render backend when deployed on Vercel, or same-origin on localhost
   * - Sends both cookies (credentials: 'include') and Bearer session token fallback
   * - Safely parses JSON so HTML error pages / cold-start 502s never throw raw JSON syntax errors
   */
  window.portalFetch = async function portalFetch(path, options) {
    var opts = options ? Object.assign({}, options) : {};
    var timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 25000;
    var clearOn401 = opts.clearOn401 !== false;
    delete opts.timeoutMs;
    delete opts.clearOn401;

    var headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (opts.body && typeof opts.body === 'string' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    var token = window.portalAuth.getSessionId();
    if (token && !headers['Authorization']) {
      headers['Authorization'] = 'Bearer ' + token;
    }

    opts.headers = headers;
    if (!opts.credentials) {
      opts.credentials = 'include';
    }

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timerId = null;
    if (controller && !opts.signal) {
      opts.signal = controller.signal;
      timerId = setTimeout(function () {
        try { controller.abort(); } catch (_) {}
      }, timeoutMs);
    }

    var response;
    try {
      response = await fetch(window.portalApiUrl(path), opts);
    } catch (err) {
      if (timerId) clearTimeout(timerId);
      if (err && err.name === 'AbortError') {
        throw new Error('Server request timed out. The backend service may be waking up—please try again in a few seconds.');
      }
      throw new Error('Unable to reach backend server (' + (window.getPortalApiBase() || window.location.origin) + '). Please check your internet connection.');
    }
    if (timerId) clearTimeout(timerId);

    var rawText = '';
    try {
      rawText = await response.text();
    } catch (_) {
      rawText = '';
    }

    var data = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        data = null;
      }
    }

    if (response.status === 401 && clearOn401 && !headers['x-preview-role']) {
      window.portalAuth.clearSessionId();
      try {
        window.dispatchEvent(new CustomEvent('portal-auth-expired'));
      } catch (_) {}
    }

    if (!data || typeof data !== 'object') {
      if (!response.ok) {
        var fallbackMsg = response.status >= 500
          ? 'Backend server error (HTTP ' + response.status + '). Please retry in a moment.'
          : 'Unexpected server response (HTTP ' + response.status + ').';
        return {
          ok: false,
          status: response.status,
          data: { success: false, message: fallbackMsg }
        };
      }
      data = { success: true };
    }

    return {
      ok: response.ok,
      status: response.status,
      data: data
    };
  };
})(window);
