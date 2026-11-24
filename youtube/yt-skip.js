// Fallback for ads that still reach the player: jump to the end of the ad and
// click "Skip". Runs in the extension's isolated world on youtube.com.
(() => {
  "use strict";
  if (window.__sabYtSkip) return;
  window.__sabYtSkip = true;

  const SKIP_SELECTORS = [
    ".ytp-skip-ad-button",
    ".ytp-ad-skip-button",
    ".ytp-ad-skip-button-modern",
    ".ytp-ad-skip-button-container button",
  ].join(",");

  let inAd = false;
  let scheduled = false;

  function report() {
    try {
      chrome.runtime.sendMessage({ type: "ytAdSkipped" }).catch(() => {});
    } catch {
      /* extension reloaded; ignore */
    }
  }

  function check() {
    scheduled = false;
    try {
      const player = document.querySelector("#movie_player, .html5-video-player");
      const showing = !!player && player.classList.contains("ad-showing");
      if (showing) {
        const video = player.querySelector("video");
        if (video && Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.1) {
          video.currentTime = video.duration;
        }
        const skip = document.querySelector(SKIP_SELECTORS);
        if (skip) skip.click();
        if (!inAd) {
          inAd = true;
          report();
        }
      } else {
        inAd = false;
      }
    } catch {
      /* ignore */
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(check);
  }

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement || document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  // rAF pauses in background tabs; a slow interval keeps skipping there too.
  setInterval(check, 1000);
})();
