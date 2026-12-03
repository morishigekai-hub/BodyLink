// BodyLink's link to the app, with a pretend WebSocket and a pretend Chrome (its "allow this site to reach apps on
// this device?" question): linking, the first-tap rule, reconnecting, settings both ways, and looks reaching the body.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { BodyLink } from "../../web/bodylink.js";
import { simulate } from "../sim/world.js";

class FakeWS {
  static all = [];
  static refuse = false;
  constructor(url) {
    this.url = url; this.readyState = 0; this.sent = [];
    FakeWS.all.push(this);
    setTimeout(() => {
      if (FakeWS.refuse) { this.readyState = 3; if (this.onclose) this.onclose(); return; }
      this.readyState = 1; if (this.onopen) this.onopen();
    }, 1);
  }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; if (this.onclose) this.onclose(); }
  deliver(obj) { this.onmessage({ data: JSON.stringify(obj) }); }
}
globalThis.WebSocket = FakeWS;
const page = new EventTarget();
globalThis.addEventListener = page.addEventListener.bind(page);
globalThis.removeEventListener = page.removeEventListener.bind(page);
let permission = null;                                  // what Chrome would say about reaching this device
Object.defineProperty(globalThis.navigator, "permissions", {
  configurable: true,
  get: () => (permission ? { query: async ({ name }) => { if (name !== "loopback-network") throw new TypeError("unknown"); return { state: permission }; } } : undefined),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const last = () => FakeWS.all[FakeWS.all.length - 1];

beforeEach(() => { FakeWS.all = []; FakeWS.refuse = false; permission = null; });

test("links to the app on this phone, says hello, and asks for what it wants", async () => {
  const body = new BodyLink();
  await wait(10);
  assert.equal(last().url, "ws://127.0.0.1:47800/ws");
  assert.equal(body.link.state, "open");
  assert.equal(last().sent[0].t, "hello");
  assert.ok(last().sent.some((m) => m.t === "want"));
  assert.match(body.status().text, /linked/);
  body.disconnect();
});

test("the app's settings arrive and are used; changing one tells the app", async () => {
  const body = new BodyLink();
  await wait(10);
  last().deliver({ t: "config", settings: { height: 1.9, fov: 85, camHeight: 2.4 } });
  assert.equal(body.settings.height, 1.9);
  assert.equal(body.solver.cam.height, 2.4);
  body.set({ smooth: 0.8 });
  const sent = last().sent.find((m) => m.t === "set");
  assert.deepEqual(sent.settings, { smooth: 0.8 });
  assert.equal(body.solver.s.smooth, 0.8);
  body.disconnect();
});

test("looks from the app build up your body", async () => {
  const body = new BodyLink({ settings: { height: 1.78, handScale: 1.07, fov: 72, camHeight: 2.62 } });
  await wait(10);
  const sim = simulate({ scene: "still", seconds: 3, seed: 3 });
  // through the socket: every look reaches the solver
  for (const { m } of sim.messages) last().deliver(m);
  assert.equal(body.solver.looks, sim.messages.length, "every look reached the solver");
  body.disconnect();
  // the same messages on the pretend session's clock, with the game asking for the body each frame
  const game = new BodyLink({ autoConnect: false, settings: body.settings });
  let mi = 0, p = null;
  for (const r of sim.renders) {
    while (mi < sim.messages.length && sim.messages[mi].recv <= r.t) { game.onMessage(sim.messages[mi].m, sim.messages[mi].recv); mi++; }
    p = game.pose(r.t, r.head);
  }
  assert.ok(p.ready, "ready");
  assert.ok(p.hands.left.confidence > 0.5 && p.hands.right.confidence > 0.5);
  // the answer is the same object each frame (no garbage for the browser to clear up)
  assert.equal(game.pose(3, sim.renders[0].head), p);
});

test("app's news and small pictures are passed on", async () => {
  const body = new BodyLink();
  await wait(10);
  let pic = null, status = null;
  body.on("pic", (p) => { pic = p; });
  body.on("status", (s) => { status = s; });
  last().deliver({ t: "status", camera: "USB webcam 640×480", tracker: "hands (graphics chip)", fps: 30 });
  last().deliver({ t: "pic", jpg: "AAAA", w: 320, h: 240 });
  assert.equal(pic.jpg, "AAAA");
  assert.match(status.text, /USB webcam 640×480/);
  body.want({ pic: true });
  assert.ok(last().sent.some((m) => m.t === "want" && m.pic === true));
  body.disconnect();
});

test("when the app isn't there it keeps trying, and links as soon as it is", async () => {
  FakeWS.refuse = true;
  const body = new BodyLink();
  await wait(30);
  assert.equal(body.link.state, "closed");
  FakeWS.refuse = false;
  await wait(1000);
  assert.equal(body.link.state, "open");
  assert.ok(FakeWS.all.length >= 2);
  body.disconnect();
});

test("after the link drops (the app restarted) it comes back by itself", async () => {
  const body = new BodyLink();
  await wait(10);
  last().close();
  assert.equal(body.link.state, "closed");
  await wait(700);
  assert.equal(body.link.state, "open");
  body.disconnect();
});

test("on a website Chrome hasn't been allowed yet, it waits for your first tap (Chrome then asks)", async () => {
  permission = "prompt";
  const body = new BodyLink();
  await wait(10);
  assert.equal(body.link.state, "tap");
  assert.equal(FakeWS.all.length, 0, "nothing tried before the tap");
  assert.match(body.status().text, /tap the screen/);
  page.dispatchEvent(new Event("pointerdown"));
  await wait(10);
  assert.equal(body.link.state, "open");
  body.disconnect();
});

test("allowed: links at once; blocked: says how to allow it", async () => {
  permission = "granted";
  const a = new BodyLink();
  await wait(10);
  assert.equal(a.link.state, "open");
  a.disconnect();
  permission = "denied";
  const b = new BodyLink();
  await wait(10);
  assert.equal(b.link.state, "blocked");
  assert.match(b.status().text, /Site settings/);
  b.disconnect();
});

test("a game's own Connect button counts as the tap", async () => {
  permission = "prompt";
  const body = new BodyLink({ autoConnect: false });
  body.connectNow();
  await wait(10);
  assert.equal(body.link.state, "open");
  body.disconnect();
});

test("another address or port can be given (the app on another device, or a test server)", async () => {
  const body = new BodyLink({ url: "ws://192.168.1.20:47800/ws" });
  await wait(10);
  assert.equal(last().url, "ws://192.168.1.20:47800/ws");
  body.disconnect();
  const b2 = new BodyLink({ settings: { port: 47900 } });
  await wait(10);
  assert.equal(last().url, "ws://127.0.0.1:47900/ws");
  b2.disconnect();
});
