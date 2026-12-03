// The tracking brain (web/bodylink.js), checked piece by piece and then as a whole against a pretend room, person,
// ceiling webcam and phone (tests/sim/world.js). The whole-body numbers are how far off (cm), how shaky (mm) and how
// late (ms) the body comes out; the limits are set a little above what it does now, so a change that makes it worse
// fails here first.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BodySolver, solveHand, gripOf, twoBoneIK, CamAligner, GameAligner, PointKalman, CameraModel, OneEuro,
  qrot, qyaw, headingOf, makePose, DEFAULTS,
} from "../../web/bodylink.js";
import { simulate, measure, handShape, makeCamera, V, M } from "../sim/world.js";

const EXACT = { height: 1.78, handScale: 1.07, fov: 72, camHeight: 2.62 };
const deg = (r) => r * 180 / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ------------------------------------------------------------------------------------------------ the pieces
test("a hand's place in 3D comes out exactly from a clean MediaPipe look (in the middle, at the edge, mirrored)", () => {
  for (const [where, mirrored] of [[[0, 1.3, 0], false], [[0.55, 1.1, -0.35], false], [[-0.3, 1.5, 0.4], true]]) {
    const cam = makeCamera({ yaw: 0.4, height: 2.6, fov: 72, mirrored });
    const shape = handShape(0.3, 1).map((p) => M.app(M.rotY(0.7), p));
    const pts = shape.map((p) => V.add(where, p));
    const centre = V.mul(pts.reduce((s, p) => V.add(s, p), [0, 0, 0]), 1 / 21);
    const lm = [], wl = [];
    for (const p of pts) {
      const q = cam.project(p);
      lm.push(q[0], q[1]);
      let w = cam.dirToCam(V.sub(p, centre));
      if (mirrored) w = [-w[0], w[1], w[2]];
      wl.push(...w);
    }
    const model = new CameraModel(); model.setView(72, 640, 480);
    const T = solveHand(lm, wl, model, 1, mirrored);
    const truth = cam.toCam(centre);
    assert.ok(V.len(V.sub(T, truth)) < 0.001, `hand at ${where}: off by ${(V.len(V.sub(T, truth)) * 1000).toFixed(2)} mm`);
  }
});

test("grip and pinch read open hands, fists and pinches", () => {
  const wl = (pts) => pts.flat();
  assert.ok(gripOf(wl(handShape(0, 1))).grip < 0.1, "open hand");
  assert.ok(gripOf(wl(handShape(1, 1))).grip > 0.8, "fist");
  const pinch = handShape(0, 1).map((p) => p.slice());
  pinch[4] = V.add(pinch[8], [0.004, 0, 0]);
  assert.ok(gripOf(wl(pinch)).pinch > 0.9, "thumb on the index tip");
  assert.ok(gripOf(wl(handShape(0, 1))).pinch < 0.2, "thumb away");
});

test("the elbow keeps both arm bones their length and bends towards the pole; out of reach the arm goes straight", () => {
  const S = [0.2, 1.4, 0], up = 0.3, lo = 0.26;
  for (const W of [[0.3, 1.2, -0.35], [0.5, 1.6, -0.1], [0.1, 1.0, 0.1]]) {
    const E = twoBoneIK(S, W, up, lo, [0, -1, 0.2]);
    assert.ok(Math.abs(V.len(V.sub(E, S)) - up) < 1e-6, "upper arm length");
    assert.ok(Math.abs(V.len(V.sub(W, E)) - lo) < 1e-6, "forearm length");
    // the elbow is on the pole's side of the shoulder-wrist line
    const u = V.norm(V.sub(W, S)), e = V.sub(E, S), perp = V.sub(e, V.mul(u, V.dot(e, u)));
    const pole = V.sub([0, -1, 0.2], V.mul(u, V.dot([0, -1, 0.2], u)));
    assert.ok(V.dot(perp, pole) > 0, "towards the pole");
  }
  const E = twoBoneIK(S, [S[0] + 1, S[1], S[2]], up, lo, [0, -1, 0]);
  assert.ok(Math.abs(V.len(V.sub(E, S)) - up) < 1e-6 && Math.abs(E[1] - S[1]) < 0.01, "straight when out of reach");
});

test("the camera's turn is found from the headset and the phone, and one misread doesn't move it", () => {
  const a = new CamAligner();
  let t = 0;
  for (let i = 0; i < 60; i++) { t += 0.033; const head = Math.sin(t) * 2; a.feed(wrap(head - 1.2), head, t); }
  assert.ok(a.ready && Math.abs(deg(wrap(a.offset - 1.2))) < 0.5, "offset " + deg(a.offset).toFixed(1));
  t += 0.033; a.feed(2.5, 0, t);                                    // a misread picture
  assert.ok(Math.abs(deg(wrap(a.offset - 1.2))) < 0.5, "unmoved by one misread");
});

test("a mirrored picture is noticed once the head turns", () => {
  const a = new CamAligner();
  let t = 0;
  for (let i = 0; i < 150; i++) { t += 0.033; const head = Math.sin(t * 1.5) * 1.2; a.feed(wrap(-head + 0.3), head, t); }
  assert.equal(a.mirrorVerdict(), "flip");
  const b = new CamAligner();
  t = 0;
  for (let i = 0; i < 150; i++) { t += 0.033; const head = Math.sin(t * 1.5) * 1.2; b.feed(wrap(head + 0.3), head, t); }
  assert.equal(b.mirrorVerdict(), "ok");
});

test("the game's turn is lined up with the app's, and a recentre is taken within a third of a second", () => {
  const g = new GameAligner();
  let t = 0;
  for (let i = 0; i < 30; i++) { t += 0.033; g.feed(0.5 + 0.2, 0.2, t); }
  assert.ok(Math.abs(g.offset - 0.5) < 1e-3);
  g.feed(2.5, 0, t += 0.033);                                       // one odd reading: ignored
  assert.ok(Math.abs(g.offset - 0.5) < 1e-3);
  const t0 = t;
  while (Math.abs(wrap(g.offset - 1.4)) > 0.05 && t - t0 < 2) { t += 0.033; g.feed(1.4 + 0.2, 0.2, t); }
  assert.ok(t - t0 < 0.45, "took " + (t - t0).toFixed(2) + " s");
});

test("the hand filter settles on a still hand, keeps up with a steady one, and never believes impossible speeds", () => {
  const k = new PointKalman([8, 8, 0.5]);
  const R = [1e-5, 0, 0, 0, 1e-5, 0, 0, 0, 4e-4];
  for (let i = 0; i < 60; i++) k.update([0.1, 0.2, 1.2], R, i / 30);
  assert.ok(V.len(V.sub(k.p, [0.1, 0.2, 1.2])) < 1e-3 && V.len(k.v) < 0.01, "still");
  const k2 = new PointKalman([8, 8, 8]);
  for (let i = 0; i < 60; i++) k2.update([0.5 * i / 30, 0, 1], R, i / 30);
  assert.ok(Math.abs(k2.v[0] - 0.5) < 0.05 && Math.abs(k2.p[0] - 0.5 * 59 / 30) < 0.01, "steady 0.5 m/s");
  const k3 = new PointKalman([8, 8, 8]);
  for (let i = 0; i < 10; i++) k3.update([0, 0, 1], R, i / 30);
  k3.update([3, 0, 1], R, 10 / 30);                                 // 3 m in one look
  assert.ok(V.len(k3.v) <= 5.0001, "speed capped");
});

test("the One Euro filter smooths a still value and follows a moving one", () => {
  const f = new OneEuro(1, 0.5, 1);
  let out;
  for (let i = 0; i < 100; i++) out = f.filter([1 + (i % 2 ? 0.01 : -0.01)], i / 60);
  assert.ok(Math.abs(out[0] - 1) < 0.004);
  for (let i = 100; i < 200; i++) out = f.filter([(i - 100) * 0.05], i / 60);
  assert.ok(Math.abs(out[0] - 99 * 0.05) < 0.2);
});

// ------------------------------------------------------------------------------------------------ the whole body
const run = (simOpts, settings = EXACT, skip = 2) => {
  const sim = simulate({ seconds: 12, seed: 3, ...simOpts });
  const solver = new BodySolver(settings);
  return { r: measure(sim, solver, { skip }), solver, sim };
};

test("standing still, holding something: steady (little shake) and in the right place", () => {
  const { r } = run({ scene: "still" });
  assert.ok(r.ready > 0.99);
  assert.ok(r.centre.rmsCm < 4, "hands off by " + r.centre.rmsCm + " cm");
  assert.ok(r.centre.shakeMm < 3.5, "hands shake " + r.centre.shakeMm + " mm");
  assert.ok(r.elbow.rmsCm < 3, "elbows off by " + r.elbow.rmsCm);
  assert.ok(r.shoulder.rmsCm < 2.5, "shoulders off by " + r.shoulder.rmsCm);
});

test("hands moving smoothly are only a little late (the camera's delay is mostly predicted away)", () => {
  const { r } = run({ scene: "slide", dropHand: 0, dropHead: 0 });
  assert.ok(r.centre.lagMs <= 75, "late by " + r.centre.lagMs + " ms");
  assert.ok(r.centre.rmsCm < 4, "off by " + r.centre.rmsCm + " cm");
  const raw = run({ scene: "slide", dropHand: 0, dropHead: 0 }, { ...EXACT, predict: 0 }).r;
  assert.ok(raw.centre.lagMs - r.centre.lagMs >= 40, `prediction saves ${raw.centre.lagMs - r.centre.lagMs} ms`);
});

for (const [scene, lim] of Object.entries({
  punches: { centre: 15, elbow: 7, shoulder: 3 },
  reach: { centre: 6, elbow: 7.5, shoulder: 5 },
  turn: { centre: 5.5, elbow: 5, shoulder: 4 },
  look: { centre: 4, elbow: 3, shoulder: 3 },
  cross: { centre: 4.5, elbow: 3, shoulder: 2.5 },
})) {
  test(`${scene}: hands, elbows and shoulders within ${lim.centre} / ${lim.elbow} / ${lim.shoulder} cm, never mixed up`, () => {
    const { r } = run({ scene });
    assert.ok(r.ready > 0.99, "ready " + r.ready);
    assert.ok(r.centre.rmsCm < lim.centre, "hands " + r.centre.rmsCm);
    assert.ok(r.elbow.rmsCm < lim.elbow, "elbows " + r.elbow.rmsCm);
    assert.ok(r.shoulder.rmsCm < lim.shoulder, "shoulders " + r.shoulder.rmsCm);
    assert.ok(r.swapFrames <= r.bothFrames * 0.01, `mixed up in ${r.swapFrames} of ${r.bothFrames} frames`);
  });
}

test("a bit of everything for 36 s: lines up the camera and the game exactly, keeps the hands apart", () => {
  const { r, solver, sim } = run({ scene: "mixed", seconds: 36 });
  assert.ok(r.centre.rmsCm < 8, "hands " + r.centre.rmsCm);
  assert.ok(r.elbow.rmsCm < 6, "elbows " + r.elbow.rmsCm);
  assert.ok(r.swapFrames <= r.bothFrames * 0.01, `mixed up in ${r.swapFrames} of ${r.bothFrames} frames`);
  const T = 36, wantCam = sim.cam.yaw + 1.1 + 0.0003 * T, wantGame = -0.4 - 1.1;
  assert.ok(Math.abs(deg(wrap(solver.cam.yaw - wantCam))) < 2, "camera turn off by " + deg(wrap(solver.cam.yaw - wantCam)).toFixed(1));
  assert.ok(Math.abs(deg(wrap(solver.gameAlign.offset - wantGame))) < 1, "game turn off by " + deg(wrap(solver.gameAlign.offset - wantGame)).toFixed(1));
});

// ------------------------------------------------------------------------------------------------ hard conditions
test("a mirrored webcam is found by itself once you turn your head, and then tracks as well as told", () => {
  const { solver } = run({ scene: "mixed", seconds: 36, seed: 5, cam: { mirrored: true } });
  assert.equal(solver.mirror, true);
  const told = run({ scene: "mixed", seconds: 36, seed: 5, cam: { mirrored: true } }, { ...EXACT, mirrored: true }).r;
  const plain = run({ scene: "mixed", seconds: 36, seed: 5 }).r;
  assert.ok(Math.abs(told.centre.rmsCm - plain.centre.rmsCm) < 0.5, "mirrored (told) as good as not mirrored");
});

test("the headset hidden for 3 s (your hands over it): the hands carry on", () => {
  const { r } = run({ scene: "turn", seconds: 14, seed: 5, miss: [[4, 7]] }, EXACT, 3);
  assert.ok(r.centre.rmsCm < 5, "hands " + r.centre.rmsCm);
});

test("things that aren't your hands (a Joy-Con, a toy) are ignored", () => {
  const ghost = run({ scene: "mixed", seconds: 36, seed: 5, ghost: 0.1 }).r;
  const clean = run({ scene: "mixed", seconds: 36, seed: 5 }).r;
  assert.ok(ghost.centre.rmsCm < clean.centre.rmsCm + 0.5, `${ghost.centre.rmsCm} vs ${clean.centre.rmsCm}`);
});

test("the phone's sensor drifting 6 degrees a minute is followed", () => {
  const { r } = run({ scene: "mixed", seconds: 36, seed: 5, drift: 0.0017 });
  assert.ok(r.centre.rmsCm < 8, "hands " + r.centre.rmsCm);
});

test("a camera tilted 6 degrees, a lossy link, standing off to one side: still usable", () => {
  for (const o of [{ cam: { tilt: 0.1 } }, { dropHand: 0.08, dropHead: 0.15 }, { base: [0.5, 0, -0.4] }]) {
    const { r } = run({ scene: "mixed", seconds: 36, seed: 5, ...o });
    assert.ok(r.centre.rmsCm < 10 && r.elbow.rmsCm < 8, JSON.stringify(o) + ": " + r.centre.rmsCm + " / " + r.elbow.rmsCm);
  }
});

test("the game recentring (its 'ahead' turned 90 degrees) is caught up within half a second", () => {
  const sim = simulate({ scene: "still", seconds: 10, seed: 3, gameJump: { t: 5, by: Math.PI / 2 } });
  const solver = new BodySolver(EXACT);
  let mi = 0, worst = 0;
  for (const r of sim.renders) {
    while (mi < sim.messages.length && sim.messages[mi].recv <= r.t) { solver.feed(sim.messages[mi].m, sim.messages[mi].recv); mi++; }
    const p = solver.pose(r.t, r.head);
    if (r.t > 5.5) {
      const e = V.len(V.sub([p.hands.left.position.x, p.hands.left.position.y, p.hands.left.position.z], r.truth.left.centre));
      worst = Math.max(worst, e);
    }
  }
  assert.ok(worst < 0.12, "worst after 0.5 s: " + (worst * 100).toFixed(1) + " cm");
});

test("garbage from the link never breaks it (no NaN anywhere)", () => {
  const { solver, sim } = run({ scene: "still", seconds: 4 });
  const bad = [null, {}, { t: "m" }, { t: "m", hands: [{}] }, { t: "m", hands: [{ lm: [], wl: [] }] },
    { t: "m", imu: [NaN, 0, 0, 1], head: { x: NaN } }, { t: "m", imu: [0, 0, 0, 1], head: { x: 0.5, y: 0.5, dx: 0, dy: 0 } },
    { t: "m", age: -50, imu: [0, 0, 0, 2] }, { t: "m", hands: [{ lm: new Array(42).fill(0.5), wl: new Array(63).fill(0) }] },
    { t: "m", age: 1e9, hands: [{ lm: new Array(42).fill(NaN), wl: new Array(63).fill(NaN) }] }, { t: "m", w: 0, h: 0 }];
  for (const b of bad) solver.feed(b, 4.1);
  const p = solver.pose(4.12, sim.renders[100].head);
  assert.ok(!/NaN|null/.test(JSON.stringify(p)));
});

// ------------------------------------------------------------------------------------------------ calibrating
test("calibrating (arms straight out in front) measures your hand size and arm length", async () => {
  for (const cam of [{}, { fov: 90, height: 2.4 }]) {
    const sim = simulate({ scene: "forward", seconds: 6, seed: 9, cam });
    const solver = new BodySolver({ height: 1.78, fov: cam.fov || 72, camHeight: cam.height || 2.62 });
    let result = null, started = false;
    for (const { m, recv } of sim.messages) {
      if (!started && recv > 1.5) { started = true; solver.startCalibration(2.5).then((r) => { result = r; }); }
      solver.feed(m, recv);
    }
    await Promise.resolve();
    assert.ok(result && result.ok, JSON.stringify(cam) + " " + JSON.stringify(result));
    assert.ok(Math.abs(result.handScale - 1.07) < 0.035, "hand size " + result.handScale);
    assert.ok(Math.abs(result.armScale - 0.995) < 0.05, "arms " + result.armScale);
  }
});

test("calibrating fails clearly when your hands can't both be seen", async () => {
  const sim = simulate({ scene: "tpose", seconds: 6, seed: 9 });           // a T-pose doesn't fit a 72° webcam 1 m up
  const solver = new BodySolver({ height: 1.78, fov: 72, camHeight: 2.62 });
  let result = null, started = false;
  for (const { m, recv } of sim.messages) {
    if (!started && recv > 1.5) { started = true; solver.startCalibration(2.5).then((r) => { result = r; }); }
    solver.feed(m, recv);
  }
  await Promise.resolve();
  assert.ok(result && !result.ok && /both hands/.test(result.why));
});

test("settings: smoothness and prediction change the filters; the defaults are what the README says", () => {
  const s = new BodySolver({ smooth: 1, predict: 100 });
  const q1 = s.tune.q;
  s.configure({ smooth: 0 });
  assert.ok(s.tune.q > q1 * 100, "smooth 0 is far quicker than smooth 1");
  assert.equal(s.tune.ahead, 0.1);
  assert.equal(DEFAULTS.port, 47800);
  assert.equal(DEFAULTS.predict, 60);
  assert.equal(DEFAULTS.smooth, 0.5);
  const p = makePose();
  assert.ok(p.hands.left.points.length === 21 && p.arms.right.elbow && p.head.quaternion.w === 1);
  // (the room helpers agree with three.js's conventions: a yaw of +90 degrees faces left, -x)
  assert.ok(Math.abs(headingOf(qyaw(Math.PI / 2)) - Math.PI / 2) < 1e-9);
  assert.ok(V.len(V.sub(qrot(qyaw(Math.PI / 2), [0, 0, -1]), [-1, 0, 0])) < 1e-9);
});
