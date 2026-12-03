// ==== tests/sim/world.js :: A pretend room, person, ceiling webcam and phone, to test bodylink.js without a phone.
//
// It makes exactly the messages the BodyLink app sends (what MediaPipe and the headset finder would report from a
// webcam looking straight down, plus the phone's motion sensor), and the true body they came from, so the tests can
// measure how far off, how shaky and how late bodylink.js is.
//
// Written separately from bodylink.js on purpose (its own maths, from first principles): if the two disagree about
// which way is up, left or round, the tests show it.
//
// The true room: x right, y up, z towards the back (three.js). The webcam hangs at (0, camHeight, 0) looking straight
// down; the top of its picture points along the room direction at heading `camYaw` (0 = -z; + = turned left).

// ---- maths (plain, separate from the library's)
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]),
};
V.norm = (a) => V.mul(a, 1 / (V.len(a) || 1));
// rotation matrices (rows), applied as M v
export const M = {
  rotY: (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]],
  rotX: (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]],
  rotZ: (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]],
  mul: (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j])),
  app: (A, v) => A.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]),
  cols: (x, y, z) => [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]],
};
// rotation about any axis (Rodrigues)
M.axis = (ax, a) => {
  const [x, y, z] = V.norm(ax), c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
};
// matrix -> quaternion [x, y, z, w] (only for handing the phone's turn to the library)
export function quatOf(m) {
  const tr = m[0][0] + m[1][1] + m[2][2];
  let x, y, z, w;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = s / 4; x = (m[2][1] - m[1][2]) / s; y = (m[0][2] - m[2][0]) / s; z = (m[1][0] - m[0][1]) / s; }
  else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2; w = (m[2][1] - m[1][2]) / s; x = s / 4; y = (m[0][1] + m[1][0]) / s; z = (m[0][2] + m[2][0]) / s; }
  else if (m[1][1] > m[2][2]) { const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2; w = (m[0][2] - m[2][0]) / s; x = (m[0][1] + m[1][0]) / s; y = s / 4; z = (m[1][2] + m[2][1]) / s; }
  else { const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2; w = (m[1][0] - m[0][1]) / s; x = (m[0][2] + m[2][0]) / s; y = (m[1][2] + m[2][1]) / s; z = s / 4; }
  const l = Math.hypot(x, y, z, w);
  return [x / l, y / l, z / l, w / l];
}
const headingOfDir = (f) => Math.atan2(-f[0], -f[2]);

// repeatable randomness
export function rng(seed = 1) {
  let a = seed >>> 0;
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  next.gauss = () => { let u = 0, v = 0; while (u === 0) u = next(); while (v === 0) v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return next;
}

// ---- a hand: 21 points (MediaPipe's order) in the hand's own space for a RIGHT hand, palm down: x to the little
// finger's side, y the back of the hand, fingers along -z (from the wrist). Metres, an average adult hand.
const HAND = [
  [0, 0, 0],
  [-0.022, -0.008, -0.03], [-0.04, -0.012, -0.055], [-0.055, -0.015, -0.078], [-0.065, -0.016, -0.098],
  [-0.024, 0, -0.092], [-0.026, 0, -0.132], [-0.027, 0, -0.157], [-0.028, 0, -0.178],
  [0, 0, -0.095], [0, 0, -0.14], [0, 0, -0.168], [0, 0, -0.19],
  [0.02, 0, -0.089], [0.021, 0, -0.128], [0.022, 0, -0.153], [0.023, 0, -0.172],
  [0.038, -0.002, -0.079], [0.041, -0.002, -0.105], [0.043, -0.002, -0.122], [0.044, -0.002, -0.138],
];
// the hand with its fingers curled (0 open, 1 fist): each finger bends towards the palm at each joint
export function handShape(curl, side) {
  const out = HAND.map((p) => p.slice());
  const chains = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
  for (let f = 0; f < 5; f++) {
    const ch = chains[f], bends = f === 0 ? [0.2, 0.4, 0.4] : [1.3, 1.6, 1.0];
    let R = M.rotX(0);
    for (let j = 0; j < 3; j++) {
      R = M.mul(R, M.rotX(-bends[j] * curl));
      // every point past joint j turns round joint j
      const pivot = out[ch[j]];
      const seg = V.sub(HAND[ch[j + 1]], HAND[ch[j]]);
      out[ch[j + 1]] = V.add(pivot, M.app(R, seg));
    }
  }
  if (side < 0) for (const p of out) p[0] = -p[0];          // a left hand: the mirror image
  return out;
}

// ---- the person: sizes (true ones, a little different from the library's averages, as a real body is)
export function makePerson(o = {}) {
  return {
    height: o.height || 1.78,
    upper: o.upper || 0.305, fore: o.fore || 0.265,
    shoulderHalf: o.shoulderHalf || 0.185, shoulderDrop: o.shoulderDrop || 0.17, shoulderBack: 0.025,
    eyeOff: [0, 0.075, -0.08], hairOff: [0, 0.2, 0.0],
    handSize: o.handSize || 1.07,               // their hands against MediaPipe's standard hand
    neckY: (o.height || 1.78) * 0.936 - 0.075,
  };
}

// Head turn: yaw (+ left), pitch (+ up), roll -> matrix head -> room
export const headMatrix = (yaw, pitch, roll = 0) => M.mul(M.rotY(yaw), M.mul(M.rotX(pitch), M.rotZ(roll)));

// One arm from its joint angles (in the body's own directions: right = +x, up, forward = -z):
// flex: raise forwards, abd: raise sideways (out), rot: the upper arm's twist (which way the elbow points), elbow:
// the bend, pron: the forearm's twist (0 = back of hand up), wflex: the wrist's bend. side: +1 right, -1 left.
export function armFK(S, bodyYaw, side, a, P) {
  const B = M.rotY(bodyYaw);
  // upper arm: from straight down, raised forwards then out
  let u = M.app(M.mul(M.rotZ(side * a.abd), M.rotX(a.flex)), [0, -1, 0]);
  // the elbow's hinge: square to the upper arm, twisted by rot
  let hinge = V.norm(V.sub([1, 0, 0], V.mul(u, u[0])));
  hinge = M.app(M.axis(u, -side * a.rot), hinge);
  const f = M.app(M.axis(hinge, a.elbow), u);
  u = M.app(B, u); const fw = M.app(B, f); hinge = M.app(B, hinge);
  const E = V.add(S, V.mul(u, P.upper));
  const W = V.add(E, V.mul(fw, P.fore));
  // the hand: back of the hand up (as far as the forearm allows), twisted by pron, bent by wflex
  let back = V.sub([0, 1, 0], V.mul(fw, fw[1]));
  if (V.len(back) < 0.2) back = V.sub(M.app(B, [0, 0, 1]), V.mul(fw, V.dot(M.app(B, [0, 0, 1]), fw)));
  back = M.app(M.axis(fw, side * a.pron), V.norm(back));
  const lateral = V.norm(V.cross(back, V.mul(fw, -1)));       // x of the hand frame: y × z with z = -fingers
  const fingers = M.app(M.axis(lateral, a.wflex || 0), fw);
  const back2 = M.app(M.axis(lateral, a.wflex || 0), back);
  const z = V.mul(V.norm(fingers), -1), y = V.norm(back2), x = V.cross(y, z);
  return { E, W, R: M.cols(x, y, z) };
}

// ---- motions: each gives the body's state at time t
const S = Math.sin, C = Math.cos;
export const SCENES = {
  // standing still, holding the hands in front of the chest (like holding Joy-Cons): only breathing sway
  still: (t) => ({ neck: [0.12 + 0.004 * S(t * 1.3), 0, -0.05 + 0.003 * S(t * 0.9)], bodyYaw: 0.3, headYaw: 0.3 + 0.03 * S(t * 0.5), pitch: -0.25, roll: 0,
    L: { flex: 0.75, abd: 0.12, rot: 0.6, elbow: 1.35, pron: 0.1, wflex: 0.1 }, R: { flex: 0.8, abd: 0.15, rot: 0.6, elbow: 1.3, pron: 0.1, wflex: 0.1 }, curl: 0.65 }),
  // boxing: quick punches straight out, one hand then the other (about 2.5 m/s at the fist)
  punches: (t) => {
    const p = (ph) => Math.max(0, S(t * 2 * Math.PI * 0.9 + ph)) ** 2;
    const a = p(0), b = p(Math.PI);
    return { neck: [0.05, 0, 0], bodyYaw: -0.4, headYaw: -0.4, pitch: -0.1, roll: 0,
      L: { flex: 0.9 + 0.55 * a, abd: 0.25 - 0.15 * a, rot: 0.9 - 0.5 * a, elbow: 2.0 - 1.85 * a, pron: 0.3, wflex: 0 },
      R: { flex: 0.9 + 0.55 * b, abd: 0.25 - 0.15 * b, rot: 0.9 - 0.5 * b, elbow: 2.0 - 1.85 * b, pron: 0.3, wflex: 0 }, curl: 0.95 };
  },
  // slow reaching about: up, out to the side, across, down
  reach: (t) => ({ neck: [0.1 * S(t * 0.4), 0, 0.08 * C(t * 0.33)], bodyYaw: 0.8, headYaw: 0.8 + 0.3 * S(t * 0.7), pitch: 0.1 * S(t * 0.5), roll: 0.05 * S(t),
    L: { flex: 1.0 + 0.9 * S(t * 0.8), abd: 0.6 + 0.5 * S(t * 0.6 + 1), rot: 0.5, elbow: 0.6 + 0.5 * C(t * 0.9), pron: 0.4 * S(t * 0.5), wflex: 0.2 * S(t) },
    R: { flex: 1.0 + 0.8 * C(t * 0.7), abd: 0.5 + 0.6 * S(t * 0.5), rot: 0.4, elbow: 0.7 + 0.6 * S(t * 1.1), pron: -0.3 * S(t * 0.4), wflex: 0.1 }, curl: 0.4 + 0.3 * S(t * 0.3) }),
  // turning right round, slowly, with the hands up in front (aiming)
  turn: (t) => ({ neck: [0.15, 0, -0.1], bodyYaw: t * 0.55, headYaw: t * 0.55 + 0.15 * S(t * 1.1), pitch: -0.15, roll: 0,
    L: { flex: 1.25, abd: 0.05, rot: 0.5, elbow: 0.7, pron: 0.2, wflex: 0 }, R: { flex: 1.1, abd: 0.25, rot: 0.6, elbow: 1.2, pron: 0.2, wflex: 0 }, curl: 0.7 }),
  // looking round (left, right, up, down) while the hands stay put
  look: (t) => ({ neck: [0, 0, 0], bodyYaw: -1.2, headYaw: -1.2 + 0.85 * S(t * 1.2), pitch: 0.45 * S(t * 0.7), roll: 0.1 * S(t * 0.9),
    L: { flex: 0.6, abd: 0.15, rot: 0.6, elbow: 1.4, pron: 0, wflex: 0 }, R: { flex: 0.7, abd: 0.1, rot: 0.6, elbow: 1.2, pron: 0, wflex: 0 }, curl: 0.6 }),
  // the arms straight out to the sides (for calibrating), facing along the picture's width
  tpose: (t) => ({ neck: [0.03, 0, 0.02], bodyYaw: 1.45, headYaw: 1.45, pitch: -0.05, roll: 0,
    L: { flex: 0, abd: 1.55, rot: 0, elbow: 0.03, pron: 0, wflex: 0 }, R: { flex: 0, abd: 1.55, rot: 0, elbow: 0.03, pron: 0, wflex: 0 }, curl: 0.1 }),
  // both arms straight out in front (calibrating when a T-pose doesn't fit in the camera's view)
  forward: (t) => ({ neck: [0, 0, 0.1], bodyYaw: 0.9, headYaw: 0.9, pitch: -0.1, roll: 0,
    L: { flex: 1.57, abd: 0.12, rot: 0, elbow: 0.03, pron: 0, wflex: 0 }, R: { flex: 1.57, abd: 0.12, rot: 0, elbow: 0.03, pron: 0, wflex: 0 }, curl: 0.1 }),
  // the hands crossing over each other in front of you
  cross: (t) => {
    const k = 0.5 + 0.5 * S(t * 1.4);
    return { neck: [0, 0, 0], bodyYaw: 2.2, headYaw: 2.2, pitch: -0.3, roll: 0,
      L: { flex: 1.0, abd: 0.4 - 0.75 * k, rot: 0.7, elbow: 0.9 + 0.4 * k, pron: 0, wflex: 0 }, R: { flex: 1.0, abd: 0.4 - 0.75 * k, rot: 0.7, elbow: 0.9 + 0.4 * k, pron: 0, wflex: 0 }, curl: 0.5 };
  },
};
// the hands sliding side to side together, smoothly (a clean test of how late the hands are)
SCENES.slide = (t) => {
  const k = 0.32 * S(t * Math.PI);
  return { neck: [0, 0, 0], bodyYaw: 0.2, headYaw: 0.2, pitch: -0.2, roll: 0,
    L: { flex: 1.1, abd: 0.25 - k, rot: 0.5, elbow: 0.9, pron: 0, wflex: 0 }, R: { flex: 1.1, abd: 0.25 + k, rot: 0.5, elbow: 0.9, pron: 0, wflex: 0 }, curl: 0.5 };
};
// a bit of everything, one after another, each blending into the next over a second (as a real person moves on)
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function mix(a, b, k) {
  if (typeof a === "number") return a + (b - a) * k;
  if (Array.isArray(a)) return a.map((x, i) => mix(x, b[i], k));
  const o = {};
  for (const key of Object.keys(a)) o[key] = key === "bodyYaw" || key === "headYaw" ? a[key] + wrapA(b[key] - a[key]) * k : mix(a[key], b[key], k);
  return o;
}
SCENES.mixed = (t) => {
  const order = ["still", "reach", "punches", "look", "turn", "cross"];
  const i = Math.floor(t / 6) % order.length, into = t - Math.floor(t / 6) * 6;
  const now = SCENES[order[i]](t);
  if (into > 1 || t < 6) return now;
  const was = SCENES[order[(i + order.length - 1) % order.length]](t);
  const k = 0.5 - 0.5 * Math.cos(Math.PI * into);
  return mix(was, now, k);
};

// The true body at time t
export function bodyAt(P, scene, t, base = [0, 0, 0]) {
  const st = SCENES[scene](t);
  const neck = V.add(V.add(base, [st.neck[0], P.neckY + st.neck[1], st.neck[2]]), [0, 0, 0]);
  const H = headMatrix(st.headYaw, st.pitch, st.roll);
  const eyes = V.add(neck, M.app(H, P.eyeOff));
  const hair = V.add(neck, M.app(H, P.hairOff));
  const B = M.rotY(st.bodyYaw);
  const c = V.add(neck, M.app(B, [0, -P.shoulderDrop, P.shoulderBack]));
  const sh = { left: V.add(c, M.app(B, [-P.shoulderHalf, 0, 0])), right: V.add(c, M.app(B, [P.shoulderHalf, 0, 0])) };
  const arms = {};
  for (const side of ["left", "right"]) {
    const sgn = side === "right" ? 1 : -1;
    const fk = armFK(sh[side], st.bodyYaw, sgn, side === "right" ? st.R : st.L, P);
    const shape = handShape(st.curl, sgn);
    const pts = shape.map((p) => V.add(fk.W, M.app(fk.R, V.mul(p, P.handSize))));
    arms[side] = { shoulder: sh[side], elbow: fk.E, wrist: fk.W, R: fk.R, pts };
  }
  return { st, neck, eyes, hair, H, B, arms, headYaw: st.headYaw };
}

// ---- the webcam
export function makeCamera(o = {}) {
  const yaw = o.yaw ?? 0.6, h = o.height ?? 2.62, fov = o.fov ?? 72, w = o.w ?? 640, hh = o.h ?? 480;
  const tx = Math.tan(fov * Math.PI / 360), ty = tx * hh / w;
  const up = [-Math.sin(yaw), 0, -Math.cos(yaw)], right = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const tilt = o.tilt ? M.rotX(o.tilt) : null;
  const ax = { x: right, y: V.mul(up, -1), z: [0, -1, 0] };
  if (tilt) { ax.x = M.app(tilt, ax.x); ax.y = M.app(tilt, ax.y); ax.z = M.app(tilt, ax.z); }
  const C0 = [0, h, 0];
  return {
    yaw, height: h, fov, w, h: hh, tx, ty, mirrored: !!o.mirrored, ax, C: C0,
    toCam(p) { const d = V.sub(p, C0); return [V.dot(d, ax.x), V.dot(d, ax.y), V.dot(d, ax.z)]; },
    dirToCam(d) { return [V.dot(d, ax.x), V.dot(d, ax.y), V.dot(d, ax.z)]; },
    project(p) {
      const c = this.toCam(p);
      if (c[2] < 0.05) return null;
      let u = 0.5 + 0.5 * c[0] / (c[2] * tx);
      const v = 0.5 + 0.5 * c[1] / (c[2] * ty);
      if (this.mirrored) u = 1 - u;
      return [u, v, c[2]];
    },
  };
}

// ---- a whole session: the app's messages (as they'd arrive) and the frames a game would draw
// opts: { scene, seconds, seed, cam: {...}, person: {...}, appYaw, gameYaw, drift (rad/s), fps, renderHz,
//         dropHead, dropHand, ghost, noisePx, latency (true camera delay, s), latSetting (s), miss: [[t0, t1]] }
export function simulate(opts = {}) {
  const R = rng(opts.seed || 7);
  const P = makePerson(opts.person);
  const cam = makeCamera(opts.cam);
  const scene = opts.scene || "mixed", T = opts.seconds || 12;
  const fps = opts.fps || 30, hz = opts.renderHz || 120;
  const appYaw0 = opts.appYaw ?? 1.1, gameYaw0 = opts.gameYaw ?? -0.4, drift = opts.drift ?? 0.0003;
  const latency = opts.latency ?? 0.05, latSetting = opts.latSetting ?? 0.045;
  const noisePx = opts.noisePx ?? 1.0, dropHead = opts.dropHead ?? 0.06, dropHand = opts.dropHand ?? 0.03;
  const base = opts.base || [0, 0, 0];
  const appQ = (t, H) => quatOf(M.mul(M.rotY(appYaw0 + drift * t), H));
  const jump = opts.gameJump || null;              // the game recentring: its "ahead" turns by `by` at time `t`
  const gameYawAt = (t) => gameYaw0 + drift * t + (jump && t >= jump.t ? jump.by : 0);
  const gameQ = (t, H) => quatOf(M.mul(M.rotY(gameYawAt(t)), H));
  const messages = [], renders = [];
  let n = 0;
  for (let k = 0; ; k++) {
    const tau = k / fps + (R() - 0.5) * 0.004;          // when the picture is really taken
    if (tau > T) break;
    const b = bodyAt(P, scene, tau, base);
    const arrival = tau + latency;
    const send = arrival + 0.011 + R() * 0.008;          // the trackers' time
    const recv = send + 0.0008 + R() * 0.0015;
    const capGuess = arrival - latSetting;               // what the app takes as the picture's time
    const bAt = (tt) => bodyAt(P, scene, tt, base);
    const m = { t: "m", n: n++, age: +(((send - arrival) + latSetting) * 1000).toFixed(2), w: cam.w, h: cam.h, hands: [],
      imu: appQ(capGuess, bAt(capGuess).H), imuNow: appQ(send, bAt(send).H), lat: latSetting * 1000 };
    // the headset finder: the top of your head, which way you face; missing now and then (your hand over it)
    const hairPix = cam.project(b.hair);
    let headHidden = R() < dropHead;
    for (const side of ["left", "right"]) {
      const hp = cam.project(b.arms[side].pts[9]);
      if (hp && hairPix && hp[2] < hairPix[2] && Math.hypot(hp[0] - hairPix[0], (hp[1] - hairPix[1]) * cam.ty / cam.tx) < 0.06) headHidden = true;
    }
    if (opts.miss) for (const [a, z] of opts.miss) if (tau >= a && tau < z) headHidden = true;
    if (hairPix && !headHidden) {
      const f = M.app(b.H, [0, 0, -1]);
      const flat = V.norm([f[0], 0, f[2]]);
      const d = cam.dirToCam(flat);
      let ang = Math.atan2(d[1], d[0]) + R.gauss() * 0.04;
      if (R() < 0.015) ang = R() * Math.PI * 2;              // a misread
      let dx = Math.cos(ang), dy = Math.sin(ang);
      if (cam.mirrored) dx = -dx;
      m.head = { x: +(hairPix[0] + R.gauss() * 0.004).toFixed(4), y: +(hairPix[1] + R.gauss() * 0.004).toFixed(4), dx: +dx.toFixed(4), dy: +dy.toFixed(4), sz: +(0.14 / hairPix[2]).toFixed(4) };
    }
    // the hands, as MediaPipe gives them
    const order = R() < 0.5 ? ["left", "right"] : ["right", "left"];
    for (const side of order) {
      if (R() < dropHand) continue;
      const pts = b.arms[side].pts;
      const pix = pts.map((p) => cam.project(p));
      const inside = pix.filter((p) => p && p[0] > 0 && p[0] < 1 && p[1] > 0 && p[1] < 1).length;
      if (inside < 15) continue;
      // hidden under your head (from above)?
      const mid = cam.project(pts[9]);
      if (mid && hairPix && mid[2] > hairPix[2] && Math.hypot(mid[0] - hairPix[0], (mid[1] - hairPix[1]) * cam.ty / cam.tx) < 0.05) continue;
      const centre = V.mul(pts.reduce((s, p) => V.add(s, p), [0, 0, 0]), 1 / 21);
      const lm = [], wl = [];
      for (let i = 0; i < 21; i++) {
        const p = pix[i] || [0.5, 0.5, 1];
        lm.push(+(p[0] + R.gauss() * noisePx / cam.w).toFixed(5), +(p[1] + R.gauss() * noisePx / cam.h).toFixed(5));
        let w = cam.dirToCam(V.mul(V.sub(pts[i], centre), 1 / P.handSize));
        if (cam.mirrored) w = [-w[0], w[1], w[2]];
        wl.push(+(w[0] + R.gauss() * 0.003).toFixed(5), +(w[1] + R.gauss() * 0.003).toFixed(5), +(w[2] + R.gauss() * 0.007).toFixed(5));
      }
      m.hands.push({ lm, wl, hd: R() < 0.8 ? (side === "left" ? "Left" : "Right") : (side === "left" ? "Right" : "Left"), hs: 0.95 });
    }
    // now and then a "hand" that isn't one (a Joy-Con, a toy), far from you
    if (opts.ghost && R() < opts.ghost) {
      const gx = 0.05 + R() * 0.1, gy = 0.85 + R() * 0.1, lm = [], wl = [];
      for (let i = 0; i < 21; i++) { lm.push(gx + HAND[i][0] * 0.3, gy + HAND[i][2] * 0.3); wl.push(HAND[i][0], HAND[i][2], HAND[i][1]); }
      m.hands.push({ lm, wl, hd: "Right", hs: 0.6 });
    }
    messages.push({ recv, m, tau });
  }
  messages.sort((a, b) => a.recv - b.recv);
  // the game's frames: its head (the phone's motion, live), and where everything truly is in the game's space
  const G = opts.gameEyes || [0, 1.6, 0];
  for (let i = 0; ; i++) {
    const t = i / hz;
    if (t > T) break;
    const b = bodyAt(P, scene, t, base);
    const gq = gameQ(t, b.H);
    const turn = M.rotY(gameYawAt(t));
    const toGame = (p) => V.add(G, M.app(turn, V.sub(p, b.eyes)));
    const truth = {
      eyes: b.eyes, neck: toGame(b.neck),
      left: { shoulder: toGame(b.arms.left.shoulder), elbow: toGame(b.arms.left.elbow), wrist: toGame(b.arms.left.wrist), centre: toGame(V.mul(b.arms.left.pts.reduce((s, p) => V.add(s, p), [0, 0, 0]), 1 / 21)), tip: toGame(b.arms.left.pts[8]) },
      right: { shoulder: toGame(b.arms.right.shoulder), elbow: toGame(b.arms.right.elbow), wrist: toGame(b.arms.right.wrist), centre: toGame(V.mul(b.arms.right.pts.reduce((s, p) => V.add(s, p), [0, 0, 0]), 1 / 21)), tip: toGame(b.arms.right.pts[8]) },
      headYaw: b.headYaw, room: b,
    };
    renders.push({ t, head: { position: G, quaternion: gq }, truth });
  }
  return { messages, renders, P, cam, opts };
}

// Run a session through bodylink.js (a BodySolver) and measure it.
// skip: seconds at the start not counted (lining up); returns per-joint errors (cm), shakiness, lateness and more.
export function measure(sim, solver, opts = {}) {
  const skip = opts.skip ?? 1.5;
  const msgs = sim.messages;
  let mi = 0;
  const rows = [];
  for (const r of sim.renders) {
    while (mi < msgs.length && msgs[mi].recv <= r.t) { solver.feed(msgs[mi].m, msgs[mi].recv); mi++; }
    const p = solver.pose(r.t, r.head);
    if (r.t < skip) continue;
    const g = (o) => [o.x, o.y, o.z];
    rows.push({
      t: r.t, ready: p.ready, truth: r.truth,
      left: { seen: p.hands.left.confidence > 0.5, wrist: g(p.arms.left.wrist), elbow: g(p.arms.left.elbow), shoulder: g(p.arms.left.shoulder), centre: g(p.hands.left.position), tip: g(p.hands.left.points[8]) },
      right: { seen: p.hands.right.confidence > 0.5, wrist: g(p.arms.right.wrist), elbow: g(p.arms.right.elbow), shoulder: g(p.arms.right.shoulder), centre: g(p.hands.right.position), tip: g(p.hands.right.points[8]) },
      head: g(p.head.position),
    });
  }
  const out = { frames: rows.length, ready: rows.filter((r) => r.ready).length / Math.max(1, rows.length) };
  for (const joint of ["wrist", "elbow", "shoulder", "centre", "tip"]) {
    const errs = [], jit = [], lagErr = {};
    for (const side of ["left", "right"]) {
      const seq = rows.filter((r) => r.ready && r[side].seen);
      for (const r of seq) errs.push(V.len(V.sub(r[side][joint], r.truth[side][joint])));
      // shakiness: the error's quick wobble (what's left after a 50 ms running average), mm
      for (let i = 3; i < seq.length - 3; i++) {
        if (seq[i + 3].t - seq[i - 3].t > 0.06) continue;
        const e = (r) => V.sub(r[side][joint], r.truth[side][joint]);
        let avg = [0, 0, 0];
        for (let j = -3; j <= 3; j++) avg = V.add(avg, e(seq[i + j]));
        jit.push(V.len(V.sub(e(seq[i]), V.mul(avg, 1 / 7))));
      }
      // lateness: the delay that best matches the output to the truth
      for (let lag = -0.04; lag <= 0.16; lag += 0.005) {
        let s = 0, c = 0;
        const truthAt = (t) => { const i = Math.round((t - sim.renders[0].t) * (sim.opts.renderHz || 120)); const rr = sim.renders[i]; return rr ? rr.truth[side][joint] : null; };
        for (const r of seq) { const tr = truthAt(r.t - lag); if (tr) { s += V.len(V.sub(r[side][joint], tr)) ** 2; c++; } }
        if (c) lagErr[lag.toFixed(3)] = Math.sqrt(s / c);
      }
    }
    const rms = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / Math.max(1, errs.length));
    const jrms = Math.sqrt(jit.reduce((s, e) => s + e * e, 0) / Math.max(1, jit.length));
    let bestLag = 0, best = Infinity;
    for (const [k, v] of Object.entries(lagErr)) if (v < best) { best = v; bestLag = +k; }
    out[joint] = { rmsCm: +(rms * 100).toFixed(2), maxCm: +((errs.length ? Math.max(...errs) : 0) * 100).toFixed(1), shakeMm: +(jrms * 1000).toFixed(2), lagMs: Math.round(bestLag * 1000), n: errs.length };
  }
  // the hands mixed up: the left output nearer the right truth (and far from its own)
  let swaps = 0, both = 0;
  for (const r of rows) {
    if (!r.ready || !r.left.seen || !r.right.seen) continue;
    both++;
    const own = V.len(V.sub(r.left.centre, r.truth.left.centre)) + V.len(V.sub(r.right.centre, r.truth.right.centre));
    const crossed = V.len(V.sub(r.left.centre, r.truth.right.centre)) + V.len(V.sub(r.right.centre, r.truth.left.centre));
    if (crossed < own && own > 0.2) swaps++;
  }
  out.swapFrames = swaps; out.bothFrames = both;
  out.seen = { left: rows.filter((r) => r.left.seen).length / Math.max(1, rows.length), right: rows.filter((r) => r.right.seen).length / Math.max(1, rows.length) };
  return out;
}
