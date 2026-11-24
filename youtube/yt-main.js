// Runs in YouTube's page (MAIN world) at document_start.
// Removes ad slots from player responses before the player reads them.
// Best effort: YouTube changes often. Every path is wrapped so a failure can
// never break the page; it just lets the ad through (yt-skip.js then skips it).
(() => {
  "use strict";
  if (window.__sabYtMain) return;
  window.__sabYtMain = true;

  const AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];

  function clean(target) {
    if (!target || typeof target !== "object") return;
    for (const k of AD_KEYS) if (k in target) delete target[k];
  }

  function strip(obj) {
    try {
      if (obj && typeof obj === "object") {
        clean(obj);
        clean(obj.playerResponse);
        if (Array.isArray(obj)) for (const item of obj) item && clean(item.playerResponse);
      }
    } catch {
      /* ignore */
    }
    return obj;
  }

  // 1. Initial page data: `var ytInitialPlayerResponse = {...}` in an inline script.
  try {
    let value = strip(window.ytInitialPlayerResponse);
    Object.defineProperty(window, "ytInitialPlayerResponse", {
      configurable: true,
      enumerable: true,
      get: () => value,
      set: (v) => {
        value = strip(v);
      },
    });
  } catch {
    /* ignore */
  }

  // 2. Anything parsed from JSON text (SPA navigation, embedded configs).
  try {
    const origParse = JSON.parse;
    JSON.parse = function parse(...args) {
      return strip(origParse.apply(this, args));
    };
  } catch {
    /* ignore */
  }

  // 3. fetch() responses such as /youtubei/v1/player read via response.json().
  try {
    const origJson = Response.prototype.json;
    Response.prototype.json = function json() {
      return origJson.call(this).then(strip);
    };
  } catch {
    /* ignore */
  }
})();
