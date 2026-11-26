# Simple Ad Blocker (Chrome + Firefox, Manifest V3)

Blocks ads, trackers and YouTube ads. One-click on/off, per-site pause, keyboard shortcut, blocked counts.
No build step, no dependencies, no network calls of its own.

## Install in Chrome (load unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and pick this folder (`~/ai/adblock`)
4. Pin it: puzzle-piece icon → pin **Simple Ad Blocker**

After editing any file, click the ↻ reload button on the extension's card.

## Install in Firefox (128+)

Check your version at **Firefox menu (☰) → Help → About Firefox**. It needs 128 or newer.

Regular Firefox only keeps **signed** add-ons installed permanently. Pick one option:

| Option | Survives restart? | Best for |
|---|---|---|
| A. Temporary add-on | No | Trying it out, development |
| B. Sign it via Mozilla (unlisted) | Yes | Everyday use in regular Firefox |
| C. Firefox Developer Edition / Nightly, unsigned | Yes | Developers who already use those builds |

### A. Temporary add-on (quickest)

1. In the address bar, open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…**
3. Go to this folder (`~/ai/adblock`) and select **`manifest.json`**
4. "Simple Ad Blocker" appears in the list. It's removed when Firefox quits, so repeat these steps after each restart.
5. After editing any file, click **Reload** on its card in that same page.

Alternative: `npx web-ext run` (needs Node.js) opens a fresh Firefox profile with the extension loaded and reloads it automatically when files change.

### B. Permanent install via Mozilla signing (free, stays private)

1. Make a free account at [addons.mozilla.org/developers](https://addons.mozilla.org/developers/).
2. Build the package from this folder:
   ```sh
   npx web-ext lint    # optional: check for problems first
   npx web-ext build   # creates web-ext-artifacts/simple_ad_blocker-1.0.0.zip
   ```
   (`web-ext-config.mjs` keeps dev-only files out of the zip.)
3. On the developer hub, click **Submit a New Add-on** → choose **On your own** (unlisted, not public) → upload the zip.
4. Unlisted add-ons are signed automatically, usually within minutes. Download the signed **`.xpi`** from the add-on's page.
5. Install it: drag the `.xpi` onto a Firefox window (or **about:addons → gear icon → Install Add-on From File…**) and click **Add**.

To ship an update, bump `"version"` in `manifest.json`, then repeat steps 2–5.

### C. Developer Edition / Nightly (unsigned)

1. In `about:config`, set `xpinstall.signatures.required` to `false` (this setting only works in Developer Edition, Nightly and ESR).
2. Run `npx web-ext build`, rename the zip in `web-ext-artifacts/` from `.zip` to `.xpi`.
3. Install it via **about:addons → gear icon → Install Add-on From File…**

### After installing (all options)

1. **Pin the icon**: click the puzzle-piece (Extensions) button in the toolbar → gear icon next to **Simple Ad Blocker** → **Pin to Toolbar**.
2. **Grant site access**: click the icon. If the popup shows **Allow access**, click it and approve. Firefox lets you withhold site access, and without it cosmetic ad hiding and YouTube ad skipping don't run. (You can also set it at **about:addons → Simple Ad Blocker → Permissions** → "Access your data for all websites".)
3. Open a news site and check that the popup's "Blocked on this page" count goes up.

### Chrome vs Firefox differences

- One codebase and one manifest. Chrome runs `background.js` as a service worker (`background.service_worker`); Firefox runs it as an event page (`background.scripts`). Chrome shows a harmless warning about the `scripts` key, and Firefox about `minimum_chrome_version`.
- **Page count on the badge** may not show in Firefox. The popup's "Blocked on this page" still works (on Firefox it's read via `getMatchedRules`, which is rate-limited, so it can briefly show `—`).
- Shortcut is changed at `about:addons` → gear icon → **Manage Extension Shortcuts**.

## Use

| Control | What it does |
|---|---|
| Popup switch | Global on/off. Icon turns grey and badge shows `OFF` when off. |
| **Pause on this site** | Allowlists the current site (and its subdomains). Reload the page to apply. |
| `Alt+Shift+A` (`Option+Shift+A` on Mac) | Toggles global on/off. Change it at `chrome://extensions/shortcuts` (Firefox: `about:addons` → gear icon → **Manage Extension Shortcuts**). |
| Badge number | Requests blocked on the current page. |
| Popup stats | Blocked on this page, blocked in total, YouTube ads skipped. |

## How it works

- **Network blocking**: `rules/ads.json` + `rules/trackers.json` are static `declarativeNetRequest` rulesets. They only block *third-party* requests and never `main_frame`, so you can still visit e.g. `criteo.com` directly.
- **Per-site pause**: a dynamic `allowAllRequests` rule (priority 100, above every block rule) plus `excludeMatches` on the content scripts.
- **Cosmetic hiding**: `cosmetic/cosmetic.css` hides leftover empty ad slots. It is registered dynamically (`chrome.scripting.registerContentScripts`), so it doesn't run at all when off or paused.
- **YouTube**: `youtube/yt-main.js` (page world) strips ad data from player responses. `youtube/yt-skip.js` jumps to the end of and skips any ad that still plays. `youtube/yt.css` hides feed/banner ads.

## Add domains / selectors

1. Add a domain (one per line) to `lists/ads.txt` or `lists/trackers.txt`. Subdomains are covered automatically. For a path-specific block use `||host.com/path` syntax.
2. Add CSS selectors to `cosmetic/selectors.txt`.
3. Rebuild and check:
   ```sh
   node scripts/build-rules.mjs
   node scripts/validate.mjs
   ```
4. Reload the extension in `chrome://extensions`.

If a site breaks, find the culprit in DevTools → Network (blocked requests show `net::ERR_BLOCKED_BY_CLIENT`), then remove that domain from the list or just pause the site.

Icons are generated by `node scripts/make-icons.mjs`.

## Manual test checklist

- [ ] Extension loads in `chrome://extensions` with no errors on the card (Firefox: `about:debugging`, check **Inspect** console)
- [ ] **Firefox site access**: remove it in `about:addons` → Permissions → popup shows **Allow access**; grant it → banner gone, cosmetic/YouTube blocking works without reload of the extension
- [ ] **Ads blocked**: open a news site (e.g. a large newspaper homepage). Ad slots are gone, badge shows a number
- [ ] DevTools → Network shows `ERR_BLOCKED_BY_CLIENT` for e.g. `doubleclick.net`, `google-analytics.com`
- [ ] **Global off**: flip the popup switch off → icon grey, badge `OFF`; reload the page → ads come back
- [ ] **Global on**: flip on → green icon; reload → ads gone again
- [ ] **Shortcut**: press `Alt+Shift+A` (Mac: `Option+Shift+A`) → icon toggles grey/green
- [ ] **Pause on this site**: click it → button turns orange, "Reload page" link appears; reload → ads shown on this site only; another site still blocked
- [ ] **Resume**: click again, reload → ads blocked again on that site
- [ ] Pause survives a browser restart (quit Chrome, reopen, check popup)
- [ ] **Counts**: "Blocked on this page" matches the badge; "Blocked in total" goes up within ~2 min of browsing
- [ ] **YouTube**: play several videos → no pre-roll (or it's skipped instantly), no feed/banner ads; "YouTube ads skipped" increases when the fallback fires
- [ ] YouTube with the extension paused for `youtube.com` → ads return after reload (proves the pause path)
- [ ] Logging into a site that uses "Sign in with Google/Facebook" still works

## Known limits

- **YouTube is best effort.** YouTube changes its player and ad delivery often and may show an anti-adblock warning. If ads return, the selectors/keys in `youtube/` need updating, or pause YouTube.
- **Lifetime total is approximate.** It polls `getMatchedRules` every 2 min (both browsers rate-limit that API), so requests in tabs closed before a poll may not be counted. The per-page count is exact.
- **Domain lists are small** (~300 curated domains vs ~80k in EasyList). Covers the big networks, so some smaller ads will get through. Add domains as you find them.
- Settings and lists reset to defaults only if you remove the extension. Reloading keeps your allowlist.
