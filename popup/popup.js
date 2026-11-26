"use strict";

const $ = (id) => document.getElementById(id);
const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString());
let tab = null;
let host = null;

function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

async function render() {
  const s = await chrome.runtime.sendMessage({ type: "getState", tabId: tab?.id, host });
  if (!s || s.error) return;

  $("enabled").checked = s.enabled;
  $("status").textContent = s.enabled ? "ON" : "OFF";
  $("status").classList.toggle("on", s.enabled);

  $("host").textContent = host || "This page can't be blocked";
  const btn = $("siteBtn");
  btn.disabled = !host || !s.enabled;
  btn.textContent = s.paused ? "Resume blocking on this site" : "Pause on this site";
  btn.classList.toggle("paused", s.paused);
  const hint = $("siteHint");
  hint.hidden = !s.paused;
  if (s.paused) hint.textContent = `Paused for ${s.pausedBy} and its subdomains.`;

  $("page").textContent = s.enabled && !s.paused ? fmt(s.pageBlocked) : "—";
  $("total").textContent = fmt(s.totalBlocked);
  $("yt").textContent = fmt(s.ytSkips);
}

// Firefox treats host permissions as optional: users can decline or revoke
// them, which silently stops cosmetic and YouTube blocking. Offer to re-grant.
const ALL_SITES = { origins: ["<all_urls>"] };

async function renderAccess() {
  const has = await chrome.permissions.contains(ALL_SITES).catch(() => true);
  $("access").hidden = has;
}

$("accessBtn").addEventListener("click", async () => {
  // Must be called directly from the click (user gesture), before any await.
  const granted = await chrome.permissions.request(ALL_SITES).catch(() => false);
  if (granted) window.close();
  else await renderAccess();
});

$("enabled").addEventListener("change", async (e) => {
  await chrome.runtime.sendMessage({ type: "setEnabled", value: e.target.checked });
  await render();
});

$("siteBtn").addEventListener("click", async () => {
  if (!host) return;
  await chrome.runtime.sendMessage({ type: "toggleSite", host });
  $("reloadBtn").hidden = false;
  await render();
});

$("reloadBtn").addEventListener("click", () => {
  if (tab) chrome.tabs.reload(tab.id);
  window.close();
});

(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  host = tab ? hostOf(tab.url) : null;
  await Promise.all([render(), renderAccess()]);
})();
