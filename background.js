// Background: global toggle, per-site allowlist, shortcut, badge/icon, stats.
// Runs as a service worker in Chrome and as an event page in Firefox (the
// manifest declares both; each browser uses the key it supports).
"use strict";

const IS_FIREFOX = chrome.runtime.getURL("").startsWith("moz-extension:");

const RULESETS = ["ads", "trackers"];
// Allowlist rules MUST outrank every static block rule (those use priority 1).
// scripts/validate.mjs checks this.
const ALLOW_PRIORITY = 100;
const STATS_ALARM = "sync-stats";
const STATS_PERIOD_MIN = 2; // getMatchedRules is quota-limited (~20 calls / 10 min)

const DEFAULTS = { enabled: true, allowlist: [], totalBlocked: 0, ytSkips: 0, lastSync: 0 };

// Content scripts are registered dynamically so that "off" and "paused on this
// site" really stop them from running (no race on page load).
const CONTENT_SCRIPTS = [
  {
    id: "cosmetic",
    matches: ["<all_urls>"],
    css: ["cosmetic/cosmetic.css"],
    runAt: "document_start",
    allFrames: true,
  },
  {
    id: "yt-main",
    matches: ["*://*.youtube.com/*"],
    js: ["youtube/yt-main.js"],
    runAt: "document_start",
    world: "MAIN",
  },
  {
    id: "yt-skip",
    matches: ["*://*.youtube.com/*"],
    js: ["youtube/yt-skip.js"],
    css: ["youtube/yt.css"],
    runAt: "document_start",
  },
];

const ICONS = (state) => ({
  16: `icons/${state}-16.png`,
  32: `icons/${state}-32.png`,
  48: `icons/${state}-48.png`,
  128: `icons/${state}-128.png`,
});

const getState = () => chrome.storage.local.get(DEFAULTS);

// Serialise state changes so rapid toggles (e.g. holding the shortcut) can't
// interleave unregister/register calls.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch((e) => console.error(e));
  return run;
}

function siteMatches(host, entry) {
  return host === entry || host.endsWith("." + entry);
}

async function syncRulesets(enabled) {
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    enabled ? { enableRulesetIds: RULESETS } : { disableRulesetIds: RULESETS }
  );
}

async function syncAllowlistRules(allowlist) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((r) => r.id),
    addRules: allowlist.map((site, i) => ({
      id: i + 1,
      priority: ALLOW_PRIORITY,
      action: { type: "allowAllRequests" },
      condition: { requestDomains: [site], resourceTypes: ["main_frame", "sub_frame"] },
    })),
  });
}

async function syncContentScripts(enabled, allowlist) {
  await chrome.scripting.unregisterContentScripts();
  if (!enabled) return;
  const excludeMatches = allowlist.flatMap((s) => [`*://${s}/*`, `*://*.${s}/*`]);
  await chrome.scripting.registerContentScripts(
    CONTENT_SCRIPTS.map((s) => (excludeMatches.length ? { ...s, excludeMatches } : s))
  );
}

async function syncBadge(enabled) {
  await chrome.action.setIcon({ path: ICONS(enabled ? "on" : "off") });
  await chrome.action.setBadgeBackgroundColor({ color: enabled ? "#16a34a" : "#6b7280" });
  // "" clears the global text so the per-tab blocked count shows through.
  await chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });
  await chrome.action.setTitle({ title: `Simple Ad Blocker — ${enabled ? "ON" : "OFF"} (Alt+Shift+A)` });
}

function applyState() {
  return serial(async () => {
    const { enabled, allowlist } = await getState();
    await syncRulesets(enabled);
    await syncAllowlistRules(allowlist);
    await syncContentScripts(enabled, allowlist);
    await syncBadge(enabled);
  });
}

async function setEnabled(value) {
  await chrome.storage.local.set({ enabled: !!value });
  await applyState();
}

async function toggleSite(host) {
  const { allowlist } = await getState();
  const match = allowlist.find((e) => siteMatches(host, e));
  const next = match ? allowlist.filter((e) => e !== match) : [...allowlist, host];
  await chrome.storage.local.set({ allowlist: next });
  await applyState();
  return !match;
}

// Lifetime total: poll matched rules from both block rulesets.
let lastStatsCall = 0;
async function syncStats() {
  if (Date.now() - lastStatsCall < 30_000) return; // stay well under quota
  lastStatsCall = Date.now();
  const { totalBlocked, lastSync } = await getState();
  try {
    const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ minTimeStamp: lastSync + 1 });
    const hits = rulesMatchedInfo.filter((m) => RULESETS.includes(m.rule.rulesetId));
    if (!rulesMatchedInfo.length) return;
    const newest = Math.max(...rulesMatchedInfo.map((m) => m.timeStamp));
    await chrome.storage.local.set({ totalBlocked: totalBlocked + hits.length, lastSync: newest });
  } catch (e) {
    console.warn("getMatchedRules failed (quota?)", e);
  }
}

async function pageBlockedCount(tabId) {
  if (IS_FIREFOX) {
    // Firefox's getBadgeText doesn't report the action count, so count this
    // tab's matches directly (quota-limited, hence the null fallback).
    try {
      const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId });
      return rulesMatchedInfo.filter((m) => RULESETS.includes(m.rule.rulesetId)).length;
    } catch {
      return null;
    }
  }
  // Chrome: with declarativeNetRequestFeedback, getBadgeText returns the real
  // per-tab action count (no quota).
  try {
    const text = await chrome.action.getBadgeText({ tabId });
    const n = parseInt(text, 10);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return null;
  }
}

async function init() {
  try {
    await chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  } catch (e) {
    // Not supported in every Firefox version; the popup still shows the count.
    console.warn("displayActionCountAsBadgeText unavailable", e);
  }
  await chrome.alarms.create(STATS_ALARM, { periodInMinutes: STATS_PERIOD_MIN });
  await applyState();
}

chrome.runtime.onInstalled.addListener(init);
chrome.runtime.onStartup.addListener(init);
// Firefox lets users grant/revoke site access at any time; re-register content
// scripts when it changes so they start working without a browser restart.
chrome.permissions.onAdded.addListener(applyState);

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === STATS_ALARM) syncStats();
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== "toggle-blocking") return;
  const { enabled } = await getState();
  await setEnabled(!enabled);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handle = async () => {
    switch (msg?.type) {
      case "getState": {
        await syncStats();
        const s = await getState();
        const pausedBy = msg.host ? s.allowlist.find((e) => siteMatches(msg.host, e)) || null : null;
        return {
          enabled: s.enabled,
          paused: !!pausedBy,
          pausedBy,
          pageBlocked: s.enabled && msg.tabId != null ? await pageBlockedCount(msg.tabId) : null,
          totalBlocked: s.totalBlocked,
          ytSkips: s.ytSkips,
        };
      }
      case "setEnabled":
        await setEnabled(msg.value);
        return { ok: true };
      case "toggleSite":
        return { paused: await toggleSite(msg.host) };
      case "ytAdSkipped": {
        const { ytSkips } = await getState();
        await chrome.storage.local.set({ ytSkips: ytSkips + 1 });
        return { ok: true };
      }
      default:
        return { error: "unknown message" };
    }
  };
  handle().then(sendResponse, (e) => sendResponse({ error: String(e) }));
  return true; // async response
});
