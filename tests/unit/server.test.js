// The app's real server and hub (Java: LinkServer + Hub + Settings), run by the pretend app (tests/java/FakeApp), with
// real WebSocket clients: Node's own, and the BodyLink library itself.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { BodyLink } from "../../web/bodylink.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let app, port;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  if (!existsSync(path.join(root, "build/java/FakeApp.class"))) execFileSync("sh", ["tests/java/run.sh"], { cwd: root, stdio: "ignore" });
  if (!existsSync(path.join(root, "build/replay.txt"))) execFileSync("node", ["tests/browser/make-replay.mjs", "build/replay.txt", "mixed", "36"], { cwd: root, stdio: "ignore" });
  app = spawn("java", ["-cp", "build/java", "FakeApp", "0", "web", "build/replay.txt"], { cwd: root });
  port = await new Promise((resolve, reject) => {
    let text = "";
    app.stdout.on("data", (d) => { text += d; const m = /ready (\d+)/.exec(text); if (m) resolve(+m[1]); });
    app.on("exit", (c) => reject(new Error("the pretend app stopped: " + c)));
    setTimeout(() => reject(new Error("the pretend app didn't start")), 15000);
  });
});
after(() => { if (app) app.kill(); });

// a WebSocket client that keeps everything it's sent
function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const got = [];
  ws.onmessage = (e) => { got.push(JSON.parse(e.data)); };
  const opened = new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const until = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = got.find(pred); if (m) return m; await wait(10); } throw new Error("never came"); };
  return { ws, got, opened, until, send: (o) => ws.send(typeof o === "string" ? o : JSON.stringify(o)) };
}

test("the viewer page and the library are served from the phone itself", async () => {
  const index = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-type"), /text\/html/);
  assert.match(await index.text(), /BodyLink/);
  const lib = await fetch(`http://127.0.0.1:${port}/bodylink.js`);
  assert.match(lib.headers.get("content-type"), /javascript/);
  assert.equal(lib.headers.get("access-control-allow-origin"), "*");
  assert.match(await lib.text(), /export class BodyLink/);
  const missing = await fetch(`http://127.0.0.1:${port}/no-such-file.js`);
  assert.equal(missing.status, 404);
  await missing.text();
});

test("a page that links gets the settings and the news at once, then a stream of looks", async () => {
  const c = client();
  await c.opened;
  const config = await c.until((m) => m.t === "config");
  assert.equal(config.settings.height, 1.75);
  assert.ok(Array.isArray(config.settings.games));
  await c.until((m) => m.t === "status");
  const t0 = Date.now();
  await wait(1000);
  const looks = c.got.filter((m) => m.t === "m").length;
  assert.ok(looks >= 20 && looks <= 40, `${looks} looks in a second`);
  assert.ok(c.got.filter((m) => m.t === "m").every((m) => Array.isArray(m.hands) && m.imu), "each look is whole");
  void t0;
  c.ws.close();
});

test("small webcam pictures come only while a page asks for them", async () => {
  const c = client();
  await c.opened;
  await wait(500);
  assert.equal(c.got.filter((m) => m.t === "pic").length, 0);
  c.send({ t: "want", pic: true });
  const p = await c.until((m) => m.t === "pic");
  assert.match(p.jpg, /^\/9j\//, "a JPEG");
  c.send({ t: "want", pic: false });
  await wait(300);
  const n = c.got.filter((m) => m.t === "pic").length;
  await wait(600);
  assert.equal(c.got.filter((m) => m.t === "pic").length, n, "no more after saying no");
  c.ws.close();
});

test("a setting changed by one page reaches every page (checked and kept within limits)", async () => {
  const a = client(), b = client();
  await Promise.all([a.opened, b.opened]);
  await a.until((m) => m.t === "config"); await b.until((m) => m.t === "config");
  a.send({ t: "set", settings: { height: 1.9, fov: 900, nonsense: 1 } });
  const cb = await b.until((m) => m.t === "config" && m.settings.height === 1.9);
  assert.equal(cb.settings.fov, 170, "kept within limits");
  assert.equal(cb.settings.nonsense, undefined, "unknown settings ignored");
  a.send({ t: "set", settings: { height: 1.75, fov: 70 } });
  await b.until((m) => m.t === "config" && m.settings.height === 1.75);
  a.ws.close(); b.ws.close();
});

test("big and broken messages from a page don't break the link", async () => {
  const c = client();
  await c.opened;
  c.send("x".repeat(70000));                          // (a 64-bit length frame)
  c.send("{not json");
  c.send({ t: "set", settings: "nope" });
  c.send({ t: "set", settings: { height: 1.8 } });
  await c.until((m) => m.t === "config" && m.settings.height === 1.8);
  c.send({ t: "set", settings: { height: 1.75 } });
  await c.until((m) => m.t === "config" && m.settings.height === 1.75);
  c.ws.close();
});

test("many pages at once, joining and leaving, all keep getting looks", async () => {
  const cs = Array.from({ length: 6 }, client);
  await Promise.all(cs.map((c) => c.opened));
  cs[0].ws.close(); cs[1].ws.close();
  await wait(700);
  for (const c of cs.slice(2)) assert.ok(c.got.filter((m) => m.t === "m").length > 10);
  for (const c of cs.slice(2)) c.ws.close();
});

test("the BodyLink library links to the real server and builds your body from its looks", async () => {
  const body = new BodyLink({ url: `ws://127.0.0.1:${port}/ws` });
  await wait(2500);
  assert.equal(body.link.state, "open");
  assert.ok(body.solver.looks > 40, "looks " + body.solver.looks);
  assert.match(body.status().text, /USB webcam 640×480/);
  assert.ok(body.solver.camAlign.ready, "the camera's turn found from the headset");
  const p = body.pose();                                // (the app's room: no game head)
  assert.ok(p.ready, "a body");
  body.disconnect();
});
