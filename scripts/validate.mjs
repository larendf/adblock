// Sanity checks for the extension. Exits non-zero on any failure.
// Run: node scripts/validate.mjs
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const errors = [];
const fail = (m) => errors.push(m);
const ok = (m) => console.log(`  ✓ ${m}`);

// 1. Manifest parses
let manifest;
try {
  manifest = JSON.parse(read("manifest.json"));
  ok("manifest.json parses");
} catch (e) {
  console.error(`✗ manifest.json: ${e.message}`);
  process.exit(1);
}
if (manifest.manifest_version !== 3) fail("manifest_version must be 3");

// 1b. Cross-browser: Chrome uses background.service_worker, Firefox uses
// background.scripts; both must point at the same file. Firefox needs a gecko id
// and 128+ (scripting world "MAIN").
const { service_worker: sw, scripts: bgScripts } = manifest.background;
if (!sw) fail("background.service_worker missing (Chrome)");
if (!(bgScripts?.length === 1 && bgScripts[0] === sw)) fail(`background.scripts must be ["${sw}"] (Firefox)`);
const gecko = manifest.browser_specific_settings?.gecko;
if (!gecko?.id) fail("browser_specific_settings.gecko.id missing (Firefox)");
if (!(parseInt(gecko?.strict_min_version, 10) >= 128)) fail("gecko.strict_min_version must be >= 128.0");
if (!gecko?.data_collection_permissions) fail("gecko.data_collection_permissions missing (required by AMO)");
if (sw && bgScripts && gecko?.id) ok("Chrome + Firefox background and gecko settings");

// 2. Every referenced file exists
const bg = read("background.js");
const popupJs = read("popup/popup.js");
const refs = new Set([
  manifest.background.service_worker,
  manifest.action.default_popup,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  ...manifest.declarative_net_request.rule_resources.map((r) => r.path),
  // Dynamically registered content scripts and icon paths in background.js
  ...[...bg.matchAll(/"((?:cosmetic|youtube)\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]),
  ...["on", "off"].flatMap((s) => [16, 32, 48, 128].map((n) => `icons/${s}-${n}.png`)),
]);
const html = read(manifest.action.default_popup);
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) refs.add(join(dirname(manifest.action.default_popup), m[1]));
const missing = [...refs].filter((f) => !existsSync(join(root, f)));
missing.length ? missing.forEach((f) => fail(`missing file: ${f}`)) : ok(`${refs.size} referenced files exist`);

// 3. Every permission used is declared (and nothing unused is declared)
const code = bg + popupJs;
const needs = {
  declarativeNetRequest: /chrome\.declarativeNetRequest\./,
  declarativeNetRequestFeedback: /getMatchedRules|getBadgeText/,
  storage: /chrome\.storage\./,
  scripting: /chrome\.scripting\./,
  alarms: /chrome\.alarms\./,
};
const declared = new Set(manifest.permissions);
for (const [perm, re] of Object.entries(needs)) {
  const used = re.test(code);
  if (used && !declared.has(perm)) fail(`permission "${perm}" used but not declared`);
  if (!used && declared.has(perm)) fail(`permission "${perm}" declared but unused`);
}
for (const p of declared) if (!(p in needs)) fail(`permission "${p}" not accounted for in validate.mjs`);
ok("permissions match API usage");

// 4. Rules: unique positive integer ids, never main_frame, under the static limit
const STATIC_LIMIT = 30_000;
let total = 0;
let maxBlockPriority = 0;
for (const { id, path } of manifest.declarative_net_request.rule_resources) {
  let rules;
  try {
    rules = JSON.parse(read(path));
  } catch (e) {
    fail(`${path}: ${e.message}`);
    continue;
  }
  const ids = new Set();
  for (const r of rules) {
    if (!Number.isInteger(r.id) || r.id < 1) fail(`${path}: bad rule id ${r.id}`);
    if (ids.has(r.id)) fail(`${path}: duplicate rule id ${r.id}`);
    ids.add(r.id);
    const c = r.condition || {};
    if (c.resourceTypes?.includes("main_frame")) fail(`${path}: rule ${r.id} targets main_frame`);
    if (!c.resourceTypes && !c.excludedResourceTypes?.includes("main_frame"))
      fail(`${path}: rule ${r.id} does not exclude main_frame`);
    if (!c.requestDomains && !c.urlFilter) fail(`${path}: rule ${r.id} has no domain/urlFilter`);
    maxBlockPriority = Math.max(maxBlockPriority, r.priority ?? 1);
  }
  total += rules.length;
  ok(`ruleset "${id}": ${rules.length} rules`);
}
total < STATIC_LIMIT ? ok(`total static rules ${total} < ${STATIC_LIMIT}`) : fail(`total static rules ${total} >= ${STATIC_LIMIT}`);

// 5. Allowlist priority beats every block rule
const allow = Number(bg.match(/const ALLOW_PRIORITY\s*=\s*(\d+)/)?.[1]);
if (!allow) fail("ALLOW_PRIORITY not found in background.js");
else if (allow <= maxBlockPriority) fail(`ALLOW_PRIORITY ${allow} must exceed max block priority ${maxBlockPriority}`);
else ok(`allowlist priority ${allow} > max block priority ${maxBlockPriority}`);

// 6. Command wired up
if (!manifest.commands?.["toggle-blocking"]) fail('missing "toggle-blocking" command');
else if (!bg.includes('"toggle-blocking"')) fail("toggle-blocking command not handled in background.js");
else ok("toggle-blocking command declared and handled");

if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s):`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}
console.log("\nAll checks passed.");
