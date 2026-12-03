// The viewer in real (headless) Chrome, linked to the pretend app (tests/java/FakeApp: the app's real server and hub,
// playing a recorded pretend session). Checks it links, finds the body, shows the webcam's picture with the hands and
// headset drawn on it, settings and games go to the app and come back, the headset view draws your arms, and nothing
// errors. Screenshots in tests/browser/shots/.  Run: node tests/browser/run.mjs
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shots = path.join(root, "tests/browser/shots");
mkdirSync(shots, { recursive: true });
let pw;
for (const where of ["playwright", "/home/claude/.npm-global/lib/node_modules/playwright/index.mjs"]) {
  try { pw = await import(where); break; } catch (e) { /* next */ }
}
if (!pw) { console.log("SKIP: Playwright isn't installed"); process.exit(0); }
let sharp = null;
for (const where of ["sharp", "/home/claude/.npm-global/lib/node_modules/sharp/dist/index.mjs"]) {
  try { sharp = (await import(where)).default; break; } catch (e) { /* next */ }
}

if (!sharp) console.log("(no image library: the pixel checks are skipped)");
let passed = 0, failed = 0;
const check = (ok, what) => { if (ok) { passed++; console.log("ok   " + what); } else { failed++; console.log("FAIL " + what); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

execFileSync("sh", ["tests/java/run.sh"], { cwd: root, stdio: "ignore" });
if (!existsSync(path.join(root, "build/replay.txt"))) execFileSync("node", ["tests/browser/make-replay.mjs", "build/replay.txt", "mixed", "36"], { cwd: root, stdio: "ignore" });
const app = spawn("java", ["-cp", "build/java", "FakeApp", "0", "web", "build/replay.txt"], { cwd: root });
const port = await new Promise((resolve, reject) => {
  let text = "";
  app.stdout.on("data", (d) => { text += d; const m = /ready (\d+)/.exec(text); if (m) resolve(+m[1]); });
  setTimeout(() => reject(new Error("the pretend app didn't start")), 15000);
});
const chromePath = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const browser = await pw.chromium.launch({ executablePath: chromePath, args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/`);
  // linked, and the body found
  await page.waitForFunction(() => window.__bl && window.__bl.body.out.ready, null, { timeout: 15000 }).catch(() => {});
  const st = await page.evaluate(() => ({ ready: window.__bl.body.out.ready, link: window.__bl.body.link.state, pill: document.getElementById("pill").textContent, looks: window.__bl.body.solver.looks }));
  check(st.link === "open", "linked to the app (" + st.link + ")");
  check(st.ready, "your body found and lined up");
  await page.waitForFunction(() => window.__bl.body.out.hands.left.confidence > 0.5 && window.__bl.body.out.hands.right.confidence > 0.5, null, { timeout: 10000 }).catch(() => {});
  await wait(2500);
  const pill = await page.$eval("#pill", (e) => e.textContent);
  check(/linked/.test(pill) && /looks\/s/.test(pill) && /headset seen/.test(pill), "the status line: " + pill);
  const checks = await page.$$eval("#checks .check", (els) => els.map((e) => e.textContent));
  check(checks.some((t) => /^Hands(both|left only|right only)/.test(t)), "the checks list the hands: " + checks.find((t) => /^Hands/.test(t)));
  check(checks.some((t) => /^Headset \(red\)(seen|lined up)/.test(t)), "the checks see the headset");
  check(checks.some((t) => /^WebcamUSB webcam 640×480/.test(t)), "the checks show the app's webcam");
  // the webcam's picture is drawn (not the dark "waiting" screen), with something drawn over it
  const picStats = await page.evaluate(() => {
    const c = document.getElementById("pic"), g = c.getContext("2d"), d = g.getImageData(0, 0, c.width, c.height).data;
    let bright = 0, white = 0;
    for (let i = 0; i < d.length; i += 4) { const s = d[i] + d[i + 1] + d[i + 2]; if (s > 200) bright++; if (s > 740) white++; }
    return { bright: bright / (d.length / 4), white, w: c.width, h: c.height };
  });
  check(picStats.bright > 0.5, `the webcam's picture is showing (${(picStats.bright * 100).toFixed(0)}% lit)`);
  check(picStats.white > 20, "the hands' points are drawn on it (" + picStats.white + " white pixels)");
  await page.screenshot({ path: path.join(shots, "setup.png"), fullPage: true });
  if (sharp) {
    const box = await page.$eval("#pic3d", (e) => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; });
    const shot = await page.screenshot();
    const { data, info } = await sharp(shot).extract(box).raw().toBuffer({ resolveWithObject: true });
    let skin = 0, sleeve = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > 150 && g > 90 && g < 200 && b < 140 && r > b + 50) skin++;
      if (b > 90 && b > r + 30 && g > 50 && g < 140) sleeve++;
    }
    check(skin > 150 && sleeve > 150, `the 3D view shows your arms (${skin} skin, ${sleeve} sleeve pixels)`);
  }
  // settings go to the app and come back (as from any other page)
  await page.click("#bSettings");
  await page.fill("#sHeight", "182");
  await page.dispatchEvent("#sHeight", "change");
  await page.waitForFunction(() => window.__bl.body.settings.height === 1.82, null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => window.__bl.body.settings.height === 1.82 && window.__bl.body.solver.s.height === 1.82), "a setting is used at once");
  // (the app kept it: a fresh link gets it in its settings)
  const fromApp = await new Promise((res) => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "config") { ws.close(); res(m.settings.height); } }; setTimeout(() => res(null), 3000); });
  check(fromApp === 1.82, "the app kept the setting for every page (" + fromApp + ")");
  await page.fill("#sHeight", "175");
  await page.dispatchEvent("#sHeight", "change");
  await page.screenshot({ path: path.join(shots, "settings.png"), fullPage: true });
  // games: add one, it's listed (after the round trip through the app)
  await page.click("#bGames");
  await page.fill("#gName", "Test Game");
  await page.fill("#gUrl", "https://example.com/game/");
  await page.click("#gAdd");
  await page.waitForFunction(() => [...document.querySelectorAll("#gameList button.go")].some((b) => /Test Game/.test(b.textContent)), null, { timeout: 5000 }).catch(() => {});
  const games = await page.$$eval("#gameList button.go", (els) => els.map((e) => e.textContent));
  check(games.some((g) => /Zombie Shooter/.test(g)) && games.some((g) => /Test Game/.test(g)), "games list: " + games.join(", "));
  await page.screenshot({ path: path.join(shots, "games.png"), fullPage: true });
  // remove it again
  await page.evaluate(() => { const b = [...document.querySelectorAll("#gameList .game")].find((r) => /Test Game/.test(r.textContent)); if (b) b.querySelector("button.small").click(); });
  await page.waitForFunction(() => ![...document.querySelectorAll("#gameList button.go")].some((b) => /Test Game/.test(b.textContent)), null, { timeout: 5000 }).catch(() => {});
  check(!(await page.$$eval("#gameList button.go", (els) => els.some((e) => /Test Game/.test(e.textContent)))), "a game can be removed");
  // the headset view: (headless Chrome has no motion sensor: the head's turn is copied from the app's, as a real phone's would match)
  await page.setViewportSize({ width: 915, height: 412 });
  await page.click("#bHeadset");
  await page.evaluate(() => { window.__fakeMotion = setInterval(() => { const q = window.__bl.body.solver.imuNow; if (q) window.__bl.motion.set(q[0], q[1], q[2], q[3]); }, 8); });
  await wait(2500);
  const hsState = await page.evaluate(() => { const h = window.__bl.hs; const p = h && h.arms.pose; return { mode: document.getElementById("headset").classList.contains("open"), ready: !!(p && p.ready), left: p ? p.arms.left.confidence : 0, right: p ? p.arms.right.confidence : 0, aligned: window.__bl.body.solver.gameAlign.ready }; });
  check(hsState.mode, "the headset view opens");
  check(hsState.aligned && hsState.ready, "the game's view lined up with the app's");
  check(hsState.left > 0.3 || hsState.right > 0.3, `arms in the headset view (left ${hsState.left.toFixed(2)}, right ${hsState.right.toFixed(2)})`);
  // frames per second in the headset view (headless software drawing: far slower than the phone; just a sanity check)
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / 2); }; requestAnimationFrame(f); }));
  check(fps > 2, "the headset view keeps drawing (" + fps.toFixed(1) + " frames/s in software)");
  await page.screenshot({ path: path.join(shots, "headset.png") });
  if (sharp) {
    const { data, info } = await sharp(await page.screenshot()).raw().toBuffer({ resolveWithObject: true });
    let lit = 0, leftHalf = 0, rightHalf = 0;
    for (let y = 0; y < info.height; y += 2) for (let x = 0; x < info.width; x += 2) {
      const i = (y * info.width + x) * info.channels, s = data[i] + data[i + 1] + data[i + 2];
      if (s > 60) { lit++; if (x < info.width / 2) leftHalf++; else rightHalf++; }
    }
    check(leftHalf > 1000 && rightHalf > 1000 && Math.abs(leftHalf - rightHalf) / Math.max(leftHalf, rightHalf) < 0.35, `two eye pictures side by side (${leftHalf} / ${rightHalf})`);
  }
  await page.evaluate(() => clearInterval(window.__fakeMotion));
  await page.mouse.click(400, 200);
  await wait(300);
  check(!(await page.evaluate(() => document.getElementById("headset").classList.contains("open"))), "a tap leaves the headset view");
  check(await page.evaluate(() => window.__bl.body.wanted.pic === true), "pictures wanted again back on the setup screen");
  // calibration on a moving body: finishes, with a clear answer either way
  const cal = await page.evaluate(() => window.__bl.body.solver.startCalibration(1));
  check(cal && typeof cal.ok === "boolean", "calibrating gives an answer: " + JSON.stringify(cal));
  check(errors.length === 0, "no errors in the page" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
} finally {
  await browser.close();
  app.kill();
}
console.log(`browser: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
