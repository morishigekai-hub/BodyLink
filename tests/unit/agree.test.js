// The parts that must agree across languages: the settings' defaults (the app's Settings.java and the brain's
// DEFAULTS), the viewer's settings (each one a key the app takes), the version shown, and the app's port.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { DEFAULTS, VERSION } from "../../web/bodylink.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(path.join(root, p), "utf8");

// {"height", "n", 1.0, 2.3, 1.75}, ... -> { height: { kind: "n", def: 1.75 }, ... }
function javaKeys() {
  const src = read("android/app/src/main/java/com/bodylink/app/core/Settings.java");
  const out = {};
  for (const m of src.matchAll(/\{"(\w+)", "(\w)", ([^,]+), ([^,]+), ([^}]+)\}/g)) {
    const raw = m[5].trim();
    out[m[1]] = { kind: m[2], def: raw === "null" ? null : raw === "true" ? true : raw === "false" ? false : /^"/.test(raw) ? raw.slice(1, -1) : Number(raw) };
  }
  return out;
}

test("the app's settings defaults are the brain's defaults", () => {
  const J = javaKeys();
  assert.ok(Object.keys(J).length >= 12, "found the app's keys: " + Object.keys(J).join(", "));
  for (const k of ["height", "camHeight", "fov", "mirrored", "handScale", "armScale", "headSizeRef", "smooth", "predict", "crouch"]) {
    assert.ok(k in J, "the app takes " + k);
    assert.deepEqual(J[k].def, DEFAULTS[k], k + ": app " + J[k].def + ", brain " + DEFAULTS[k]);
  }
});

test("every setting the viewer changes is one the app keeps", () => {
  const J = javaKeys();
  const viewer = read("web/viewer.js");
  const keys = [...viewer.matchAll(/key: "(\w+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 9, "viewer settings: " + keys.join(", "));
  for (const k of keys) assert.ok(k in J, "the app keeps " + k);
  assert.ok("games" in J, "the app keeps the games list");
});

test("one port everywhere: the app, the brain, the README", () => {
  assert.match(read("android/app/src/main/java/com/bodylink/app/TrackerService.java"), /PORT = 47800/);
  assert.equal(DEFAULTS.port, 47800);
  assert.match(read("README.md"), /127\.0\.0\.1:47800/);
});

test("the library's version is in the changelog", () => {
  assert.match(read("CHANGELOG.md"), new RegExp("v" + VERSION.replace(/\./g, "\\.")));
  assert.match(read("android/app-version.txt"), /^\d+\s*$/);
});

// The first build on GitHub failed only because Maven Central turned it away ("429 Too Many Requests", December 2026):
// the build must keep its downloads between builds and wait and try again when that happens.
test("the app's build rides out a busy Maven Central", () => {
  const wf = read(".github/workflows/android.yml");
  assert.match(wf, /actions\/cache@v\d+[\s\S]*~\/\.gradle\/caches/, "Gradle's downloads are kept");
  assert.match(wf, /for wait in [\d ]+;[\s\S]*gradle --no-daemon assembleRelease[\s\S]*status code 429/, "it tries again on a 429");
  assert.match(wf, /set -o pipefail/, "a failed build isn't hidden by tee");
});
