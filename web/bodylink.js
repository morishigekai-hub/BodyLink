// ==== bodylink.js :: Your body, from the BodyLink app on this phone.
//
// The BodyLink app reads the USB webcam on your ceiling (Chrome can't on the Galaxy S23), finds your hands and your
// red headset in each picture (Google's MediaPipe, on the phone's graphics chip), adds the phone's motion sensor, and
// sends all that to any page on the phone over a local link (ws://127.0.0.1:47800, nothing leaves the phone).
// This file turns those looks into your upper body, smoothly, at every frame the game draws:
//   head (where your eyes are, where you look), neck, shoulders, elbows, wrists, hands (21 points each, grip, pinch).
//
// How, in short (each part is explained where it's done):
//   - The camera's picture -> your room: the camera looks straight down; how its picture is turned in your room comes
//     from your headset (which way it faces in the picture) against the phone's motion sensor (CamAligner).
//   - Hands: MediaPipe gives each hand's points in the picture and its shape in metres; together they give where the
//     hand is in 3D (solveHand). Which one is your left and right: kept by following them (HandTrack + assign).
//   - Head: the headset's place in the picture, turned with the motion sensor's exact head turn around your neck.
//   - Shoulders: from your neck and which way your body faces (it follows your head and hands, like a real body).
//   - Elbows: from shoulder to wrist with your arm lengths (two-bone IK), the elbow pointing where a real one would,
//     helped by which way your hand points.
//   - Smooth: every part has its own filter (steady when still, quick when you move); the last look is carried
//     forward to the moment the frame is drawn, and any jump between looks fades out in a few hundredths of a second.
//   - Your game: everything is placed round the game's own head (its camera), turned the way the game's view is
//     turned (GameAligner compares the game's head turn with the app's), so it lines up by itself.
//
// Use (see README.md): const body = new BodyLink(); each frame: const p = body.pose(t, { position, quaternion }).
// No other files needed (bodylink-three.js adds ready-made arms for three.js games).

export const VERSION = "1.0.0";
export const PROTOCOL = 1;

// Everything you can change (the app keeps them, so every game uses the same; the viewer's Settings change them).
export const DEFAULTS = {
  host: "127.0.0.1",
  port: 47800,
  height: 1.75,          // your height (m)
  camHeight: 2.6,        // the webcam's height above the floor (m): Calibrate measures it
  fov: 70,               // how wide the webcam sees, side to side (degrees)
  mirrored: "auto",      // "auto": found by itself (a mirrored picture turns the wrong way as you turn); true / false
  handScale: 1,          // your hands' size against MediaPipe's standard hand (Calibrate measures it)
  armScale: 1,           // your arms against the usual length for your height (Calibrate measures it)
  smooth: 0.5,           // 0 = raw and quick, 1 = very smooth
  predict: 60,           // how far ahead (ms) the hands are carried past the newest look (hides the camera's delay)
  crouch: false,         // follow crouching (from how big your headset looks): off = your head stays at standing height
  headSizeRef: 0,        // (Calibrate) how big your headset looks when you stand
};

// ------------------------------------------------------------------------------------------------ small maths
// Vectors are [x, y, z] (metres), quaternions [x, y, z, w]. The room: x right, y up, z towards your back (three.js).
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const madd = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const UP = [0, 1, 0];

export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qrot = (q, p) => {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * p[2] - z * p[1]), ty = 2 * (z * p[0] - x * p[2]), tz = 2 * (x * p[1] - y * p[0]);
  return [p[0] + w * tx + (y * tz - z * ty), p[1] + w * ty + (z * tx - x * tz), p[2] + w * tz + (x * ty - y * tx)];
};
export const qaxis = (ax, ang) => { const s = Math.sin(ang / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; };
export const qyaw = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
export function qslerp(a, b, t) {
  let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let bb = b;
  if (c < 0) { c = -c; bb = [-b[0], -b[1], -b[2], -b[3]]; }
  if (c > 0.9995) return qnorm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
  const th = Math.acos(c), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
}
// a usable quaternion from the app (four finite numbers, about unit length), or null
const goodQuat = (q) => (Array.isArray(q) && q.length === 4 && q.every(Number.isFinite) && Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) < 0.2 ? qnorm(q) : null);
const qangle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
// The turn whose x, y, z axes are the given (unit, at right angles) directions.
export function qbasis(X, Y, Z) {
  const m00 = X[0], m10 = X[1], m20 = X[2], m01 = Y[0], m11 = Y[1], m21 = Y[2], m02 = Z[0], m12 = Z[1], m22 = Z[2];
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); w = 0.25 / s; x = (m21 - m12) * s; y = (m02 - m20) * s; z = (m10 - m01) * s; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s; }
  return qnorm([x, y, z, w]);
}
// Which way a turn faces on the ground (radians, + to the left; 0 = straight ahead, -z), and how far it looks up or
// down (|forward.y|: near 1 = straight up or down, where "which way" means little).
export const forwardOf = (q) => qrot(q, [0, 0, -1]);
export const headingOf = (q) => { const f = forwardOf(q); return Math.atan2(-f[0], -f[2]); };
const flatHeading = (v) => Math.atan2(-v[0], -v[2]);
const arr3 = (p) => (p ? (Array.isArray(p) || ArrayBuffer.isView(p) ? [p[0], p[1], p[2]] : [p.x, p.y, p.z]) : null);
const arr4 = (q) => (q ? (Array.isArray(q) || ArrayBuffer.isView(q) ? [q[0], q[1], q[2], q[3]] : [q.x, q.y, q.z, q.w]) : null);
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;
const median = (a) => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ------------------------------------------------------------------------------------------------ filters
// The One Euro filter (Casiez et al.): a smoothing that follows a slow movement gently (no shaking when you hold
// still) and opens up as the movement gets quicker (no lag when you swing). Works on any number of values at once.
export class OneEuro {
  constructor(minCutoff = 1, beta = 0.5, dCutoff = 1, gap = 0.5) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.gap = gap;
    this.x = null; this.dx = null; this.t = 0;
  }
  static alpha(cutoff, dt) { return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt)); }
  reset() { this.x = null; }
  filter(values, t) {
    if (!this.x || this.x.length !== values.length || !(t > this.t) || t - this.t > this.gap) {
      if (this.x && this.x.length === values.length && Math.abs(t - this.t) < 1e-6) return this.x;   // (the same moment twice)
      this.x = values.slice(); this.dx = values.map(() => 0); this.t = t;
      return this.x;
    }
    const dt = t - this.t;
    this.t = t;
    const aD = OneEuro.alpha(this.dCutoff, dt);
    let speed = 0;
    for (let i = 0; i < values.length; i++) {
      this.dx[i] += ((values[i] - this.x[i]) / dt - this.dx[i]) * aD;
      speed += this.dx[i] * this.dx[i];
    }
    const a = OneEuro.alpha(this.minCutoff + this.beta * Math.sqrt(speed), dt);
    for (let i = 0; i < values.length; i++) this.x[i] += (values[i] - this.x[i]) * a;
    return this.x;
  }
}

// A Kalman filter for a point that moves at a fairly steady speed (a hand): it keeps the point's place and speed and
// how sure it is of each. Each look pulls them towards what was seen: a lot where the look is exact (across the
// picture) and little where it wobbles (the distance from the camera, which comes from the hand's size). A look much
// further off than expected means a sudden move (a punch): it becomes less sure of itself at once and catches up,
// instead of trailing behind. Its speed is what carries the hand forward to the moment a frame is drawn.
// q: how freely it expects the point to speed up and slow down, per axis (bigger = quicker, shakier): the hands use
// a smaller one along the camera's line of sight (up and down, from the ceiling), where the looks wobble most.
export class PointKalman {
  constructor(q = [6, 6, 6], vmax = 5) { this.q = q; this.vmax = vmax; this.reset(); }
  reset() { this.x = null; this.P = null; this.t = -9; this.nis = 3; }
  get p() { return this.x ? [this.x[0], this.x[1], this.x[2]] : null; }
  get v() { return this.x ? [this.x[3], this.x[4], this.x[5]] : [0, 0, 0]; }
  // z: the seen point; Rm: its uncertainty (3 x 3, m², flat); t: seconds
  update(z, Rm, t) {
    if (!this.x || !(t > this.t) || t - this.t > 0.4) {
      if (this.x && Math.abs(t - this.t) < 1e-6) return;
      this.x = [z[0], z[1], z[2], 0, 0, 0];
      const P = new Array(36).fill(0);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) P[i * 6 + j] = Rm[i * 3 + j];
      for (let i = 3; i < 6; i++) P[i * 6 + i] = 1.5 * 1.5;
      this.P = P; this.t = t; this.nis = 3;
      return;
    }
    const dt = t - this.t;
    this.t = t;
    const x = this.x, P = this.P;
    // forward to now: the place moves on at its speed; it's a little less sure of both
    for (let i = 0; i < 3; i++) x[i] += x[i + 3] * dt;
    const Pp = predictCov(P, dt, this.q, 1);
    let y = [z[0] - x[0], z[1] - x[1], z[2] - x[2]];
    let S = sum33(top33(Pp), Rm);
    let Si = inv33(S);
    const nis = quad33(Si, y);
    this.nis += (nis - this.nis) * 0.3;
    let Pu = Pp;
    if (nis > 12) {                                     // much further than expected: a sudden move
      Pu = predictCov(P, dt, this.q, Math.min(nis / 12, 25));
      S = sum33(top33(Pu), Rm); Si = inv33(S);
    }
    // K = P H' S^-1 (6 x 3); x += K y; P -= K H P
    const K = new Array(18);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) {
      K[r * 3 + c] = Pu[r * 6] * Si[c] + Pu[r * 6 + 1] * Si[3 + c] + Pu[r * 6 + 2] * Si[6 + c];
    }
    for (let r = 0; r < 6; r++) x[r] += K[r * 3] * y[0] + K[r * 3 + 1] * y[1] + K[r * 3 + 2] * y[2];
    const sp = Math.hypot(x[3], x[4], x[5]);           // (no hand moves faster than this: anything more is a misread)
    if (sp > this.vmax) for (let i = 3; i < 6; i++) x[i] *= this.vmax / sp;
    const Pn = new Array(36);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
      Pn[r * 6 + c] = Pu[r * 6 + c] - (K[r * 3] * Pu[c] + K[r * 3 + 1] * Pu[6 + c] + K[r * 3 + 2] * Pu[12 + c]);
    }
    this.P = Pn;
  }
}
// (the Kalman filter's bookkeeping: 6 x 6 and 3 x 3 matrices as flat arrays)
function predictCov(P, dt, q, boost) {
  // F P F' with F = [[I, dt I], [0, I]]; plus Q per axis i: q[i] [[dt³/3, dt²/2], [dt²/2, dt]] (times boost)
  const FP = new Array(36).fill(0), out = new Array(36).fill(0);
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
    FP[r * 6 + c] = P[r * 6 + c] + (r < 3 ? dt * P[(r + 3) * 6 + c] : 0);
  }
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
    out[r * 6 + c] = FP[r * 6 + c] + (c < 3 ? dt * FP[r * 6 + c + 3] : 0);
  }
  for (let i = 0; i < 3; i++) {
    const qi = q[i] * boost, a = qi * dt * dt * dt / 3, b = qi * dt * dt / 2, d = qi * dt;
    out[i * 6 + i] += a; out[i * 6 + i + 3] += b; out[(i + 3) * 6 + i] += b; out[(i + 3) * 6 + i + 3] += d;
  }
  return out;
}
const top33 = (P) => [P[0], P[1], P[2], P[6], P[7], P[8], P[12], P[13], P[14]];
const sum33 = (A, B) => A.map((v, i) => v + B[i]);
function inv33(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-12;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
const quad33 = (M3, y) => y[0] * (M3[0] * y[0] + M3[1] * y[1] + M3[2] * y[2]) + y[1] * (M3[3] * y[0] + M3[4] * y[1] + M3[5] * y[2]) + y[2] * (M3[6] * y[0] + M3[7] * y[1] + M3[8] * y[2]);

// A turn (quaternion) smoothed the One Euro way: steady when it hardly turns, following at once when it turns fast.
class TurnFilter {
  constructor(minCutoff, beta, dCutoff = 1.5) { this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.reset(); }
  reset() { this.q = null; this.t = -9; this.w = 0; }
  filter(q, t) {
    if (!this.q || !(t > this.t) || t - this.t > 0.5) { this.q = q.slice(); this.t = t; this.w = 0; return this.q; }
    const dt = t - this.t;
    this.t = t;
    this.w += (qangle(this.q, q) / dt - this.w) * OneEuro.alpha(this.dCutoff, dt);
    this.q = qslerp(this.q, q, OneEuro.alpha(this.minCutoff + this.beta * this.w, dt));
    return this.q;
  }
}

// Smooth a moving point and know how fast it's going (for carrying it forward to the moment a frame is drawn).
// The speed is taken from the smoothed path itself (lightly smoothed again), so it's steady but doesn't lag much.
class Mover {
  constructor(minCutoff, beta, vCutoff = 6, gap = 0.5) {
    this.f = new OneEuro(minCutoff, beta, 1.2, gap); this.vCutoff = vCutoff; this.gap = gap;
    this.p = null; this.v = [0, 0, 0]; this.t = -9;
  }
  reset() { this.f.reset(); this.p = null; this.v = [0, 0, 0]; this.t = -9; }
  update(p, t) {
    const prev = this.p, pt = this.t;
    const out = this.f.filter(p, t);
    const q = [out[0], out[1], out[2]];
    if (prev && t > pt && t - pt < this.gap) {
      const dt = t - pt, a = OneEuro.alpha(this.vCutoff, dt);
      const vm = mul(sub(q, prev), 1 / dt);
      this.v = lerp3(this.v, vm, a);
    } else this.v = [0, 0, 0];
    this.p = q; this.t = t;
    return q;
  }
  // where it is at time t (carried forward with its speed, at most `ahead` seconds; slowing down after that)
  at(t, ahead) {
    if (!this.p) return null;
    const dt = clamp(t - this.t, -0.1, ahead);
    return madd(this.p, this.v, dt);
  }
}

// ------------------------------------------------------------------------------------------------ the camera
// A pinhole camera looking straight down from the ceiling. Its own space: x = the picture's right, y = the picture's
// down, z = straight out of the lens (down, to the floor). Its picture is turned in the room by `yaw` (round the up
// axis); `yaw` = 0 means the top of the picture is the room's "ahead" (-z).
export class CameraModel {
  constructor() { this.yaw = 0; this.height = 2.6; this.tx = Math.tan((70 * Math.PI) / 360); this.ty = this.tx * 0.75; this.update(); }
  setView(fovDeg, w, h) {
    this.tx = Math.tan(clamp(fovDeg, 20, 170) * Math.PI / 360);
    this.ty = this.tx * (h > 0 && w > 0 ? h / w : 0.75);
  }
  update() {
    // camera -> room: x stays x; the picture's down (y) becomes towards your back (+z); the lens (z) points down (-y)
    this.q = qmul(qyaw(this.yaw), [Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
    this.qi = qconj(this.q);
  }
  // a point in the picture (0..1 across and down) -> the direction it's seen in, as x / z and y / z of camera space
  ray(u, v) { return [(2 * u - 1) * this.tx, (2 * v - 1) * this.ty]; }
  toRoom(pc) { const r = qrot(this.q, pc); return [r[0], r[1] + this.height, r[2]]; }
  dirToRoom(dc) { return qrot(this.q, dc); }
  fromRoom(p) { return qrot(this.qi, [p[0], p[1] - this.height, p[2]]); }
  // a room point -> the picture (0..1), or null behind the lens
  project(p) {
    const c = this.fromRoom(p);
    if (c[2] < 0.02) return null;
    return [0.5 + 0.5 * c[0] / (c[2] * this.tx), 0.5 + 0.5 * c[1] / (c[2] * this.ty)];
  }
}

// One hand from MediaPipe -> where it is in 3D, in the camera's space (metres).
// lm: 21 points in the picture (flat [x, y, ...], 0..1); wl: the same 21 points' shape in metres round the hand's
// middle (flat [x, y, z, ...], MediaPipe's "world landmarks", in the camera's directions: x right, y down, z away).
// Each point is seen along a ray from the lens; the hand's shape is known; so the one place (T) where the shape fits
// all 21 rays is found by least squares (the shape's own size gives the distance: bigger in the picture = nearer).
// scale: your hand's size against MediaPipe's standard one. Returns T (the shape's middle) or null.
export function solveHand(lm, wl, cam, scale = 1, mirror = false) {
  let n = 0, sa = 0, sb = 0, saa = 0, sc = 0, sd = 0, sacbd = 0;
  for (let k = 0; k < 21; k++) {
    const u = mirror ? 1 - lm[k * 2] : lm[k * 2], v = lm[k * 2 + 1];
    const wx = (mirror ? -wl[k * 3] : wl[k * 3]) * scale, wy = wl[k * 3 + 1] * scale, wz = wl[k * 3 + 2] * scale;
    if (!Number.isFinite(u + v + wx + wy + wz)) continue;
    const a = (2 * u - 1) * cam.tx, b = (2 * v - 1) * cam.ty;
    // a (wz + Tz) = wx + Tx  ->  Tx - a Tz = a wz - wx ; the same for y with b
    const c = a * wz - wx, d = b * wz - wy;
    n++; sa += a; sb += b; saa += a * a + b * b; sc += c; sd += d; sacbd += a * c + b * d;
  }
  if (n < 8) return null;
  // the 3 x 3 normal equations [[n, 0, -sa], [0, n, -sb], [-sa, -sb, saa]] T = [sc, sd, -sacbd]
  const det = n * (n * saa - sb * sb) - sa * sa * n;
  if (Math.abs(det) < 1e-12) return null;
  const tz = (n * (-sacbd) + sa * sc + sb * sd) / (n * saa - sa * sa - sb * sb);
  const tx = (sc + sa * tz) / n, ty = (sd + sb * tz) / n;
  if (!(tz > 0.08 && tz < 8)) return null;
  return [tx, ty, tz];
}

// How curled the fingers are (0 open .. 1 fist) and how pinched thumb and index are (0 apart .. 1 touching),
// from the hand's shape in metres (sizes measured against the palm, so any hand size works).
export function gripOf(wl) {
  const P = (k) => [wl[k * 3], wl[k * 3 + 1], wl[k * 3 + 2]];
  const wrist = P(0), palm = len(sub(P(9), wrist));
  if (!(palm > 1e-4)) return { grip: 0, pinch: 0 };
  // each fingertip's distance from the wrist, against the palm's length: open (each finger its own length), or a fist
  let g = 0;
  const open = [1.9, 2.0, 1.82, 1.55];
  [8, 12, 16, 20].forEach((tip, i) => { g += clamp((open[i] - len(sub(P(tip), wrist)) / palm) / (open[i] - 0.95), 0, 1); });
  const pinch = clamp((0.85 - len(sub(P(4), P(8))) / palm) / (0.85 - 0.25), 0, 1);
  return { grip: g / 4, pinch };
}

// ------------------------------------------------------------------------------------------------ the body's sizes
// Average sizes for your height (anthropometry), scaled by what Calibrate measured. Metres.
export function bodySizes(s) {
  const k = s.height / 1.75, a = s.armScale || 1;
  return {
    eyes: 0.936 * s.height,                         // your eyes above the floor when you stand
    eyeOff: [0, 0.075, -0.08],                      // your eyes from the top of your neck (in your head's turn)
    hairOff: [0, 0.19, 0.01],                       // the top of your head (what the camera sees) from there too
    shoulderDrop: 0.165 * k, shoulderBack: 0.02 * k, shoulderHalf: 0.17 * k,
    upper: 0.172 * s.height * a, fore: 0.15 * s.height * a,   // shoulder -> elbow, elbow -> wrist
  };
}

// ------------------------------------------------------------------------------------------------ lining up
// How the camera's picture is turned in the room. The room's "ahead" is the phone's motion sensor's own; your headset
// in the picture says which way your head faces as the camera sees it; the phone says the same in its terms; the
// difference is how the picture is turned. Kept as a slowly moving average (the phone drifts a little, the picture's
// reading wobbles), only from moments your head isn't turning fast, and a reading far from the rest only counts if it
// keeps saying so (a misread picture says it once). (From the Zombie Shooter's YawAligner, which was checked on
// a real ceiling-webcam video.) It also finds out if the webcam's picture is mirrored: then your head seems to turn
// the opposite way in it.
export class CamAligner {
  constructor() { this.reset(); this.clearVotes(); }
  reset() { this.c = 0; this.s = 0; this.n = 0; this.t = -9; this.offset = 0; this.odd = 0; this.hist = []; }
  clearVotes() { this.votes = { same: 0, opp: 0 }; this.voteT = -9; }
  get ready() { return this.n >= 4; }
  feed(cam, phone, t, spin = 0) {
    // (mirror votes: how the two headings changed over the last half second or so, while your head turned)
    const H = this.hist;
    H.push({ cam, phone, t });
    while (H.length && t - H[0].t > 0.9) H.shift();
    const old = H.find((r) => t - r.t >= 0.3);
    if (old && t - this.voteT > 0.15) {
      const di = wrap(cam - old.cam), dp = wrap(phone - old.phone);
      if (Math.abs(dp) > 0.1 && Math.abs(dp) < 1.5 && Math.abs(di) > 0.05) {
        if (Math.sign(di) === Math.sign(dp)) this.votes.same++; else this.votes.opp++;
        this.voteT = t;
      }
    }
    if (Math.abs(spin) > 1.5) return false;
    const o = wrap(phone - cam);
    if (this.ready && Math.abs(wrap(o - this.offset)) > 0.6) {
      if (++this.odd < 6) return false;
      this.n = 0;
    }
    this.odd = 0;
    const k = this.n === 0 ? 1 : Math.max(1 - Math.exp(-Math.max(0, t - this.t) / 1.5), this.n < 4 ? 0.5 : 0);
    this.c += (Math.cos(o) - this.c) * k; this.s += (Math.sin(o) - this.s) * k;
    this.offset = Math.atan2(this.s, this.c);
    this.n++; this.t = t;
    return true;
  }
  // "flip": the picture, as it's being read now, turns the wrong way (read it mirrored the other way round);
  // "ok": it turns the right way; null: not sure yet
  mirrorVerdict() {
    const { same, opp } = this.votes, all = same + opp;
    if (all < 6) return null;
    if (opp > 0.8 * all) return "flip";
    if (same > 0.8 * all) return "ok";
    return null;
  }
}

// How the game's view is turned against the app's motion sensor. Both come from the same phone's sensors, so the
// difference only changes when the game turns its "ahead" (recentering): that's caught (a new difference that holds
// for a third of a second) and taken at once.
export class GameAligner {
  constructor() { this.reset(); }
  reset() { this.c = 0; this.s = 0; this.n = 0; this.t = -9; this.offset = 0; this.cand = null; }
  get ready() { return this.n > 0; }
  feed(game, app, t, spin = 0) {
    if (Math.abs(spin) > 2) return false;
    const o = wrap(game - app);
    if (this.n > 0 && Math.abs(wrap(o - this.offset)) > 0.35) {
      if (!this.cand || Math.abs(wrap(o - this.cand.o)) > 0.2) { this.cand = { o, t }; return false; }
      if (t - this.cand.t < 0.3) return false;
      this.n = 0;                                    // a new "ahead": start again from here
    }
    this.cand = null;
    const k = this.n === 0 ? 1 : 1 - Math.exp(-Math.max(0, t - this.t) / (this.n < 30 ? 0.3 : 2));
    this.c += (Math.cos(o) - this.c) * k; this.s += (Math.sin(o) - this.s) * k;
    this.offset = Math.atan2(this.s, this.c);
    this.n++; this.t = t;
    return true;
  }
}

// ------------------------------------------------------------------------------------------------ elbows
// The elbow, given shoulder S, wrist W, the two lengths, and roughly which way it should point (pole): there's a whole
// ring of places it could be; the one nearest the pole is taken. The wrist is kept where it was seen; a hand further
// than the arm reaches gets a straight arm (and its shoulder may come forward a little, as a real one does).
export function twoBoneIK(S, W, upper, fore, pole) {
  let d = sub(W, S);
  let dist = len(d);
  const reach = upper + fore;
  if (dist < 1e-6) { d = [0, -1, 0]; dist = 1e-6; }
  const u = mul(d, 1 / dist);
  const dd = clamp(dist, Math.abs(upper - fore) + 1e-4, reach * 0.9999);
  const cosA = clamp((upper * upper + dd * dd - fore * fore) / (2 * upper * dd), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  let n = sub(pole, mul(u, dot(pole, u)));
  if (len(n) < 1e-6) n = sub([0, -1, 0], mul(u, -u[1]));
  if (len(n) < 1e-6) n = [1, 0, 0];
  n = norm(n);
  return add(S, add(mul(u, upper * cosA), mul(n, upper * sinA)));
}

// Roughly where a natural elbow points (in the body's own directions): down, a little out to the side and back; out
// more as the hand comes up to and above the shoulder; back when the hand is behind you. side: +1 right, -1 left.
export function naturalPole(S, W, right, fwd, side) {
  const out = mul(right, side);
  const d = sub(W, S);
  const dy = d[1], df = dot(d, fwd), ds = dot(d, out);
  let p = add(add(mul(UP, -1), mul(out, 0.45)), mul(fwd, -0.3));
  if (dy > -0.2) p = madd(p, out, (dy + 0.2) * 2.2);                 // hand up: elbow out
  if (df < 0.05) p = madd(p, fwd, -(0.05 - df) * 2.5);               // hand back: elbow back
  if (ds < -0.05) p = add(p, add(mul(out, 0.25), mul(UP, -0.15)));    // hand across you: elbow out and down
  return p;
}

// ------------------------------------------------------------------------------------------------ one hand
// Follows one of your hands (left or right) from look to look: smooths where it is (side to side the camera is exact;
// the distance from the camera, which comes from the hand's size, wobbles more: so it's smoothed more), how it's
// turned, and its fingers; knows how fast it's moving; and fades out jumps between looks.
class HandTrack {
  constructor(side, tune) { this.side = side; this.tune = tune; this.kf = new PointKalman(tune.q); this.turn = new TurnFilter(tune.rotCut, tune.rotBeta); this.reset(); }
  reset() {
    this.kf.reset(); this.turn.reset();
    this.pc = null; this.t = -9; this.seenT = -9; this.firstT = -9; this.looks = 0;
    this.q = null; this.shape = null; this.grip = 0; this.pinch = 0; this.err = null; this.errT = 0;
    this.suspect = null;
  }
  // (another hand's whole state, when the two turn out to have been mixed up)
  swapWith(o) {
    for (const k of ["kf", "turn", "pc", "t", "seenT", "firstT", "looks", "q", "shape", "grip", "pinch", "err", "errT", "suspect"]) {
      const a = this[k]; this[k] = o[k]; o[k] = a;
    }
  }
  // m: { pc: the hand's middle in camera space, q (room), shape (21 points in the hand's own space), grip, pinch }
  update(m, t, cam, tRecv) {
    const T = this.tune;
    const before = this.pc ? this.at(tRecv, cam, T.ahead) : null;
    // a big jump from where it was going: a misread (or a mixed-up hand) unless the next look agrees
    if (this.pc && t - this.t < 0.3) {
      const pred = madd(this.kf.p, this.kf.v, t - this.t);
      const jump = len(sub(m.pc, pred));
      if (jump > Math.max(0.15, 4.5 * (t - this.t))) {
        if (!this.suspect || len(sub(this.suspect.pc, m.pc)) > 0.12 || t - this.suspect.t > 0.15) { this.suspect = { pc: m.pc, t }; return false; }
        this.kf.reset();                          // it held: take it as the hand's new place
      }
    }
    this.suspect = null;
    const fresh = t - this.seenT > 0.4;
    if (fresh) { this.kf.reset(); this.turn.reset(); this.shape = null; this.firstT = t; }
    // how sure each look is: across the picture, a few millimetres; along the line to the camera (from the hand's
    // size), a couple of percent of the distance
    const z = m.pc[2], a = m.pc[0] / z, b = m.pc[1] / z;
    const r = norm([a, b, 1]), sp = T.sigLat, sr = T.sigDepth * z * Math.hypot(a, b, 1);
    const Rm = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Rm.push((i === j ? sp * sp : 0) + (sr * sr - sp * sp) * r[i] * r[j]);
    this.kf.q = [T.q, T.q, T.qDepth];
    this.kf.update(m.pc, Rm, t);
    this.pc = this.kf.p; this.t = t; this.seenT = t; this.looks++;
    this.turn.minCutoff = T.rotCut; this.turn.beta = T.rotBeta;
    this.q = this.turn.filter(m.q, t).slice();
    if (!this.shape) this.shape = m.shape.map((p) => p.slice());
    else for (let k = 0; k < 21; k++) this.shape[k] = lerp3(this.shape[k], m.shape[k], 0.3);
    this.grip += (m.grip - this.grip) * 0.4; this.pinch += (m.pinch - this.pinch) * 0.4;
    // any jump between where it was being drawn and where it's drawn now fades out (no visible step)
    if (before && !fresh) {
      const after = this.at(tRecv, cam, T.ahead, true);
      this.err = sub(before, after); this.errT = tRecv;
    } else this.err = null;
    return true;
  }
  // the hand's middle in the room at time t (carried forward at most `ahead` s past the last look)
  at(t, cam, ahead, noErr = false) {
    if (!this.pc) return null;
    const dt = clamp(t - this.t, -0.05, ahead);
    let step = mul(this.surev(), dt);
    const sl = len(step);
    if (sl > 0.12) step = mul(step, 0.12 / sl);          // (never carried more than 12 cm ahead)
    const pc = add(this.pc, step);
    let p = cam.toRoom(pc);
    if (!noErr && this.err) {
      const k = Math.exp(-Math.max(0, t - this.errT) / this.tune.blend);
      if (k > 0.01) p = madd(p, this.err, k);
    }
    return p;
  }
  // Its speed, without the wobble: a hand held still still has a small, noisy "speed" (most of all up and down, from
  // the camera's point of view), which would make it shake if carried forward. Each part of the speed shrinks towards
  // nothing when it's no bigger than that noise, and is left as it is when the hand really moves.
  surev() {
    const v = this.kf.v, F = this.tune.vFloor;
    const out = [0, 0, 0];
    for (let i = 0; i < 3; i++) { const v2 = v[i] * v[i], f2 = F[i] * F[i]; out[i] = v2 > 0 ? v[i] * v2 / (v2 + f2) : 0; }
    return out;
  }
  // how sure: 1 while it's seen; fades over a second once it isn't
  confidence(t) {
    const since = t - this.seenT;
    if (!this.pc || since > 1.5) return 0;
    const settle = clamp((this.seenT - this.firstT) / 0.15 + 0.4, 0, 1);
    return clamp(1 - Math.max(0, since - 0.25) / 0.75, 0, 1) * settle;
  }
}

// ------------------------------------------------------------------------------------------------ the whole body
// Everything the looks have told us so far, and the body it adds up to. feed(message) with each look from the app;
// pose(t, head) when a frame is drawn.
const TUNE = {
  q: 8,                               // the hands: how freely they speed up and slow down (Kalman; bigger = quicker)
  qDepth: 0.5,                        // ... up and down (towards the camera), where the looks wobble most
  sigLat: 0.004,                      // the hands: how exact a look is across the picture (m)
  sigDepth: 0.022,                    // ... and along the line to the camera (a share of the distance)
  rotCut: 1.0, rotBeta: 0.25,         // the hands' turn
  vFloor: [0.06, 0.06, 0.22],         // the hands' speed noise when still (m/s; across, across, along the camera's line)
  blend: 0.035,                       // a jump between looks fades out over this long (s)
  ahead: 0.045,                       // (the `predict` setting) carried forward at most this long (s)
  neckCut: 0.6, neckBeta: 1.2,        // your neck's place (the headset's place, smoothed): you move it slowly
  poleCut: 1.2, poleBeta: 2,          // which way the elbows point
};

export class BodySolver {
  constructor(settings = {}) {
    this.s = { ...DEFAULTS, ...settings };
    this.cam = new CameraModel();
    this.camAlign = new CamAligner();
    this.gameAlign = new GameAligner();
    this.tune = { ...TUNE };
    this.hands = { left: new HandTrack(-1, this.tune), right: new HandTrack(1, this.tune) };
    this.reset();
    this.configure(this.s);
  }
  reset() {
    this.neck = new Mover(TUNE.neckCut, TUNE.neckBeta, 3, 1.5);
    this.neckY = null; this.headSeenT = -9; this.headLooks = 0; this.lastHead = null;
    this.torsoYaw = null; this.torsoT = -9;
    this.poles = { left: new OneEuro(TUNE.poleCut, TUNE.poleBeta, 1), right: new OneEuro(TUNE.poleCut, TUNE.poleBeta, 1) };
    this.poleNow = { left: null, right: null };
    this.lastT = -9; this.lastRecv = -9; this.looks = 0; this.imuCap = null; this.imuNow = null; this.imuRecv = -9;
    this.gameHist = []; this.lastApp = null; this.prevImu = null; this.spin = 0;
    this.mirror = this.s && this.s.mirrored === true;
    this.home = null;
    this.collect = null;
    this.stats = { handsSeen: 0, headSeen: 0, looks: 0, since: -9, rate: 0, handRate: 0, headRate: 0, ageMs: 0 };
    for (const h of Object.values(this.hands)) h.reset();
  }
  configure(patch) {
    Object.assign(this.s, patch);
    const s = this.s;
    this.cam.height = s.camHeight;
    this.cam.setView(s.fov, this.w || 640, this.h || 480);
    this.size = bodySizes(s);
    // smoothness: 0.5 is the tuned middle; towards 1 everything follows slow movements more gently, towards 0 quicker
    const f = Math.pow(2, (0.5 - clamp(Number(s.smooth) || 0, 0, 1)) * 4);
    Object.assign(this.tune, {
      q: TUNE.q * f * f * f, qDepth: TUNE.qDepth * f * f * f, rotCut: TUNE.rotCut * f, neckCut: TUNE.neckCut * f,
      ahead: clamp(Number(s.predict) || 0, 0, 150) / 1000,
    });
    if (s.tune && typeof s.tune === "object") Object.assign(this.tune, s.tune);   // (the tests' fine-tuning)
    if (this.neck) this.neck.f.minCutoff = this.tune.neckCut;
    if (s.mirrored === true || s.mirrored === false) this.mirror = s.mirrored;
  }

  // Your neck's height (the top of your spine, which your head turns round) when standing, and when crouching.
  standingNeck() { return this.size.eyes - this.size.eyeOff[1]; }

  // ---- one look from the app
  // m: the app's message; tRecv: when it arrived (s, this page's clock).
  feed(m, tRecv = now()) {
    if (!m || m.t !== "m") return;
    const age = clamp(Number(m.age) || 0, 0, 1000);
    const t = tRecv - age / 1000;                     // when the picture was taken
    if (m.w && m.h && (m.w !== this.w || m.h !== this.h)) { this.w = m.w; this.h = m.h; this.cam.setView(this.s.fov, m.w, m.h); }
    this.looks++; this.lastRecv = tRecv;
    const st = this.stats;
    st.ageMs = st.ageMs ? st.ageMs * 0.9 + age * 0.1 : age;
    const imu = goodQuat(m.imu);
    const imuNow = goodQuat(m.imuNow) || imu;
    // how fast your head is turning (from the motion sensor between looks)
    if (imu && this.prevImu && t > this.prevImu.t && t - this.prevImu.t < 0.3) {
      this.spin = wrap(headingOf(imu) - headingOf(this.prevImu.q)) / (t - this.prevImu.t);
    }
    if (imu) { this.prevImu = { q: imu, t }; this.imuCap = imu; }
    if (imuNow) { this.imuNow = imuNow; this.imuRecv = tRecv; this.noteAppHead(imuNow, tRecv - 0.002); }

    // ---- your head: the headset in the picture
    const hd = m.head;
    if (hd && imu && [hd.x, hd.y, hd.dx, hd.dy].every(Number.isFinite) && Math.hypot(hd.dx, hd.dy) > 0.5) {
      const dx = this.mirror ? -hd.dx : hd.dx, x = this.mirror ? 1 - hd.x : hd.x;
      const camHeading = Math.atan2(-dx, -hd.dy);      // which way it faces in the picture (0 = the picture's up)
      const f = forwardOf(imu);
      if (Math.abs(f[1]) < 0.85) this.camAlign.feed(camHeading, headingOf(imu), t, this.spin);
      if (this.s.mirrored === "auto" && this.camAlign.mirrorVerdict() === "flip") {
        this.mirror = !this.mirror;                     // read it the other way round from now on, and start again
        this.camAlign.reset(); this.camAlign.clearVotes();
        for (const h of Object.values(this.hands)) h.reset();
        this.neck.reset();
        return;
      }
      this.cam.yaw = this.camAlign.offset; this.cam.update();
      if (this.camAlign.ready) {
        // the top of your head is seen along a ray; how far down it is follows from your height (and crouching)
        const hairUp = qrot(imu, this.size.hairOff);
        let neckY = this.standingNeck();
        if (this.s.crouch && hd.sz > 0) {
          const ref = this.s.headSizeRef || this.headSizeRef();
          if (ref > 0) {
            const dTop = (this.cam.height - (neckY + hairUp[1])) * ref / hd.sz;
            const y = clamp(this.cam.height - dTop - hairUp[1], neckY - 0.9, neckY + 0.35);
            neckY = Math.abs(y - neckY) < 0.07 ? neckY : y;  // (a little either way is the picture wobbling)
          }
        }
        this.neckY = this.neckY == null ? neckY : this.neckY + (neckY - this.neckY) * 0.25;
        const depth = this.cam.height - (this.neckY + hairUp[1]);
        if (depth > 0.15) {
          const r = this.cam.ray(x, hd.y);
          const hair = this.cam.toRoom([r[0] * depth, r[1] * depth, depth]);
          const neck = sub(hair, hairUp);
          this.neck.update([neck[0], this.neckY, neck[2]], t);
          this.headSeenT = t; this.headLooks++; st.headSeen++;
        }
        this.recordSize(hd.sz, t);
      }
      this.lastHead = { x, y: hd.y, dx, dy: hd.dy, t };
    }

    // ---- your hands
    const found = [];
    for (const h of m.hands || []) {
      if (!h || !h.lm || !h.wl || h.lm.length < 42 || h.wl.length < 63) continue;
      const pc = solveHand(h.lm, h.wl, this.cam, this.s.handScale, this.mirror);
      if (!pc) continue;
      const g = gripOf(h.wl);
      found.push({ pc, raw: h, ...g });
    }
    this.lastFound = found;
    if (this.camAlign.ready || !imu) {
      const ms = found.map((f) => this.handMeasure(f)).filter(Boolean);
      this.assign(ms, t, tRecv);
      if (ms.length) st.handsSeen += ms.length;
    }
    this.updateTorso(t, imu);
    this.updatePoles(t);
    this.lastT = t;
    if (this.collect) this.collectLook(t, found, hd);
    st.looks++;
    if (tRecv - st.since >= 2) {
      if (st.since > 0) { const d = tRecv - st.since; st.rate = st.looks / d; st.handRate = st.handsSeen / d; st.headRate = st.headSeen / d; }
      st.since = tRecv; st.looks = 0; st.handsSeen = 0; st.headSeen = 0;
    }
  }

  // One found hand -> its place, turn and fingers in the room.
  handMeasure(f) {
    const { pc, raw } = f, s = this.s.handScale, mir = this.mirror ? -1 : 1;
    const W = (k) => [raw.wl[k * 3] * mir * s, raw.wl[k * 3 + 1] * s, raw.wl[k * 3 + 2] * s];
    const pts = [];
    for (let k = 0; k < 21; k++) pts.push(this.cam.dirToRoom(W(k)));       // round the hand's middle, room directions
    const centre = this.cam.toRoom(pc);
    const fwd = norm(sub(pts[9], pts[0]));                                  // wrist -> middle knuckle
    const thumbSide = norm(sub(pts[5], pts[17]));                           // little knuckle -> index knuckle
    return { pc, centre, pts, fwd, thumbSide, grip: f.grip, pinch: f.pinch, label: raw.hd, score: raw.hs };
  }

  // The hand's own turn: fingers along -z, the back of the hand +y (palm down: up), +x to the hand's right
  // (palm down: the little finger's side on the right hand, the thumb's side on the left).
  static handTurn(fwd, thumbSide, side) {
    const z = mul(fwd, -1);
    let x = side > 0 ? mul(thumbSide, -1) : thumbSide;
    x = norm(sub(x, mul(z, dot(x, z))));
    if (len(x) < 0.5) x = norm(cross(UP, z));
    const y = cross(z, x);
    return qbasis(x, y, z);
  }

  // Which seen hand is your left and which your right. Each costs more the worse it fits a side:
  //   - continuity: far from where that hand was going (the strongest clue, once both are being followed);
  //   - your body: on the wrong side of you, or out of that shoulder's reach;
  //   - your forearm: a hand's back edge (wrist side) points back along its forearm to its own shoulder, so a right
  //     hand that has crossed over to your left still points back to the right (this tells crossed hands apart);
  //   - MediaPipe's own "Left"/"Right": only once it has proved it agrees with the rest (from above it may be the
  //     wrong way round on a webcam, or unreliable: that's learnt as you play).
  // Hands that fit neither side (a Joy-Con or a toy mistaken for a hand) are dropped. And if the two were ever mixed up
  // (they started close together, say), the body clues soon outvote the continuity and they're swapped back.
  assign(ms, t, tRecv) {
    if (ms.length > 1 && len(sub(ms[0].centre, ms[1].centre)) < 0.06) ms = [ms[0]];   // the same hand seen twice
    ms = ms.slice(0, 2);
    const body = this.bodyAt(t, this.imuCap);
    const reach = this.size.upper + this.size.fore;
    const L = this.labels || (this.labels = { agree: 0.5, n: 0 });
    const labelTrust = L.n < 30 ? 0 : L.agree > 0.85 ? 1 : L.agree < 0.15 ? -1 : 0;
    const geo = (m, side) => {
      if (!body) return 0;
      const sgn = side === "right" ? 1 : -1;
      let c = 0;
      const sd = dot(sub(m.centre, body.neck), body.right) * sgn;       // + on its own side of you
      c += Math.max(0, -sd - 0.05) * 1.2;
      const sh = side === "right" ? body.shR : body.shL;
      const wrist = add(m.centre, m.pts[0]);
      const out = len(sub(wrist, sh)) - (reach + 0.15);
      if (out > 0) c += out * 4 + 0.4;
      const back = [-m.fwd[0], 0, -m.fwd[2]], toSh = [sh[0] - wrist[0], 0, sh[2] - wrist[2]];
      const lb = Math.hypot(back[0], back[2]), ls = Math.hypot(toSh[0], toSh[2]);
      if (lb > 0.4 && ls > 0.08) c += (1 - (back[0] * toSh[0] + back[2] * toSh[2]) / (lb * ls)) * 0.12;
      if (labelTrust && (m.label === "Left" || m.label === "Right")) {
        const says = (m.label === "Right") === (labelTrust > 0) ? "right" : "left";
        if (says !== side) c += 0.08;
      }
      return c;
    };
    const cont = (m, side) => {
      const tr = this.hands[side];
      const p = tr.pc && t - tr.seenT < 0.6 ? tr.at(t, this.cam, 0.1, true) : null;
      return p ? len(sub(m.centre, p)) : 0.25;
    };
    // a "hand" no arm of yours could reach (a Joy-Con on the floor, a toy, someone else) is never yours
    const reachable = (m, side) => {
      if (!body) return true;
      const sh = side === "right" ? body.shR : body.shL;
      return len(sub(add(m.centre, m.pts[0]), sh)) < reach + 0.3;
    };
    ms = ms.filter((m) => reachable(m, "left") || reachable(m, "right"));
    const cost = (m, side) => cont(m, side) + geo(m, side) + (reachable(m, side) ? 0 : 9);
    let pick = [];
    if (ms.length === 2) {
      const a = cost(ms[0], "left") + cost(ms[1], "right"), b = cost(ms[0], "right") + cost(ms[1], "left");
      pick = a <= b ? [[ms[0], "left"], [ms[1], "right"]] : [[ms[0], "right"], [ms[1], "left"]];
      // were the two followed hands mixed up? the body clues alone, held over half a second, say so
      const g = geo(pick[0][0], pick[0][1]) + geo(pick[1][0], pick[1][1]);
      const gs = geo(pick[0][0], pick[1][1]) + geo(pick[1][0], pick[0][1]);
      const ev = this.swapEv || (this.swapEv = { v: 0, t });
      const k = 1 - Math.exp(-clamp(t - ev.t, 0, 0.2) / 0.5);
      ev.v += ((g - gs) - ev.v) * k; ev.t = t;
      if (ev.v > 0.09 && body) {
        this.hands.left.swapWith(this.hands.right);
        pick = [[pick[0][0], pick[1][1]], [pick[1][0], pick[0][1]]];
        ev.v = 0;
      }
      // learning whether MediaPipe's left / right can be trusted: from clear moments (each hand well on its own side)
      if (body) {
        const clear = pick.every(([m, side]) => dot(sub(m.centre, body.neck), body.right) * (side === "right" ? 1 : -1) > 0.12);
        if (clear) for (const [m, side] of pick) {
          if (m.label !== "Left" && m.label !== "Right") continue;
          L.agree += (((m.label === "Right") === (side === "right") ? 1 : 0) - L.agree) * 0.05; L.n++;
        }
      }
    } else if (ms.length === 1) {
      pick = [[ms[0], cost(ms[0], "left") <= cost(ms[0], "right") ? "left" : "right"]];
    }
    for (const [m, side] of pick) {
      if (cost(m, side) > 1.4) continue;                                 // nowhere near you: not your hand
      const q = BodySolver.handTurn(m.fwd, m.thumbSide, side === "right" ? 1 : -1), qi = qconj(q);
      const shape = m.pts.map((p) => qrot(qi, p));
      this.hands[side].update({ pc: m.pc, q, shape, grip: m.grip, pinch: m.pinch }, t, this.cam, tRecv);
    }
  }

  // Your body's turn (which way your chest faces). Your neck turns your head a fair way on its own, so a quick look
  // round doesn't turn your chest: it only follows your head past about 25 degrees off, and drifts after it over a few
  // seconds. When both hands are out in front of you (holding something, aiming), your chest faces between them:
  // that's the best clue, and it's used most.
  updateTorso(t, imu) {
    if (!imu) return;
    const hy = headingOf(imu);
    if (this.torsoYaw == null) { this.torsoYaw = hy; this.torsoT = t; return; }
    const dt = clamp(t - this.torsoT, 0, 0.5);
    this.torsoT = t;
    let target = this.torsoYaw;
    const d = wrap(hy - target), dead = 0.45;
    if (Math.abs(d) > dead) target = wrap(target + d - Math.sign(d) * dead);
    target = wrap(target + wrap(hy - target) * (1 - Math.exp(-dt / 3)));
    // both hands out in front, near each other, between your waist and your face: you face between them
    const nk = this.neck.p;
    const Lh = this.hands.left, Rh = this.hands.right;
    if (nk && Lh.confidence(t) > 0.5 && Rh.confidence(t) > 0.5) {
      const a = Lh.at(t, this.cam, 0), b = Rh.at(t, this.cam, 0);
      const fwd = [-Math.sin(this.torsoYaw), 0, -Math.cos(this.torsoYaw)];
      const sy = nk[1] - this.size.shoulderDrop;
      const inFront = (p) => dot(sub(p, nk), fwd) > 0.15 && p[1] > sy - 0.45 && p[1] < sy + 0.3;
      if (inFront(a) && inFront(b) && len(sub(a, b)) < 0.7) {
        const v = sub(mul(add(a, b), 0.5), nk);
        const hh = flatHeading(v);
        if (Math.abs(wrap(hh - hy)) < 1.2) target = wrap(target + wrap(hh - target) * 0.6);
      }
    }
    this.torsoYaw = wrap(this.torsoYaw + wrap(target - this.torsoYaw) * (1 - Math.exp(-dt / 0.12)));
  }

  // The body (neck, which way the chest faces, shoulders) at time t; headQ: your head's turn then (room).
  bodyAt(t, headQ) {
    if (!this.neck.p) return null;
    const nk = this.neck.at(t, 0.05) || this.neck.p;
    let ty = this.torsoYaw == null ? (headQ ? headingOf(headQ) : 0) : this.torsoYaw;
    if (headQ) {                                                // (your neck only turns so far)
      const hy = headingOf(headQ), d = wrap(ty - hy), lim = 0.9;
      if (Math.abs(d) > lim) ty = wrap(hy + Math.sign(d) * lim);
    }
    const fwd = [-Math.sin(ty), 0, -Math.cos(ty)], right = [Math.cos(ty), 0, -Math.sin(ty)];
    const S = this.size;
    const c = add(nk, add(mul(UP, -S.shoulderDrop), mul(fwd, -S.shoulderBack)));
    return { neck: nk, yaw: ty, fwd, right, shL: madd(c, right, -S.shoulderHalf), shR: madd(c, right, S.shoulderHalf) };
  }

  // Which way each elbow points: the natural way for where the hand is, nudged by which way the hand points (your
  // forearm carries on from the back of your hand), smoothed.
  updatePoles(t) {
    const body = this.bodyAt(t, this.imuCap);
    if (!body) return;
    for (const side of ["left", "right"]) {
      const tr = this.hands[side];
      if (tr.confidence(t) <= 0) continue;
      const sgn = side === "right" ? 1 : -1;
      const S = sgn > 0 ? body.shR : body.shL;
      const W = this.wristOf(side, tr.at(t, this.cam, 0, true));
      let pole = naturalPole(S, W, body.right, body.fwd, sgn);
      if (tr.q) {
        const hf = qrot(tr.q, [0, 0, -1]);
        const guess = sub(madd(W, hf, -this.size.fore), S);
        const u = norm(sub(W, S));
        const perp = (v) => norm(sub(v, mul(u, dot(v, u))));
        pole = add(mul(perp(pole), 0.55), mul(perp(guess), 0.45));
      }
      this.poleNow[side] = this.poles[side].filter(norm(pole), t).slice();
    }
  }

  wristOf(side, centre) {
    const tr = this.hands[side];
    if (!tr.q || !tr.shape) return centre;
    return add(centre, qrot(tr.q, tr.shape[0]));
  }

  // ---- calibration: stand under the camera with both arms straight out (to the sides, or in front of you)
  startCalibration(seconds = 2.5) {
    return new Promise((resolve) => { this.collect = { until: null, seconds, rows: [], sizes: [], resolve }; });
  }
  collectLook(t, found, hd) {
    const C = this.collect;
    if (C.until == null) C.until = t + C.seconds;
    if (found.length === 2 && this.neck.p && this.imuCap) C.rows.push({ found, body: this.bodyAt(t, this.imuCap) });
    if (hd && hd.sz) C.sizes.push(hd.sz);
    if (t < C.until) return;
    this.collect = null;
    C.resolve(this.finishCalibration(C));
  }
  finishCalibration(C) {
    if (C.rows.length < 10) return { ok: false, why: "both hands and your headset weren't seen together long enough" };
    // where your wrists really are: at shoulder height, straight out. Their distance from the camera from their size
    // (with the hand size taken as standard) against where they should be -> your hand size.
    const shoulderY = this.standingNeck() - this.size.shoulderDrop;
    const want = this.cam.height - shoulderY;
    const ratios = [], reaches = [];
    for (const r of C.rows) {
      for (const f of r.found) {
        const raw = solveHand(f.raw.lm, f.raw.wl, this.cam, 1, this.mirror);
        if (raw) ratios.push(want / raw[2]);
      }
    }
    const handScale = clamp(median(ratios), 0.6, 1.6);
    // and with that, how far each wrist is from its shoulder: your arm's length
    const mir = this.mirror ? -1 : 1;
    for (const r of C.rows) {
      for (const f of r.found) {
        const pc = solveHand(f.raw.lm, f.raw.wl, this.cam, handScale, this.mirror);
        if (!pc) continue;
        const w = f.raw.wl;
        const wrist = this.cam.toRoom(add(pc, [w[0] * mir * handScale, w[1] * handScale, w[2] * handScale]));
        reaches.push(Math.min(len(sub(wrist, r.body.shL)), len(sub(wrist, r.body.shR))));
      }
    }
    const reach = median(reaches);
    const plain = bodySizes({ ...this.s, armScale: 1 });
    const armScale = clamp(reach / (plain.upper + plain.fore), 0.75, 1.3);
    const headSizeRef = C.sizes.length ? median(C.sizes) : 0;
    return { ok: true, handScale: +handScale.toFixed(3), armScale: +armScale.toFixed(3), headSizeRef: +headSizeRef.toFixed(4), looks: C.rows.length };
  }
  // (crouching without calibrating: the headset's usual size is learnt as you play, standing being the most usual)
  recordSize(sz, t) {
    if (!(sz > 0)) return;
    const S = this.sizes || (this.sizes = []);
    if (!S.length || t - S[S.length - 1].t > 0.2) { S.push({ sz, t }); if (S.length > 300) S.shift(); }
  }
  headSizeRef() {
    const S = this.sizes || [];
    if (S.length < 20) return 0;
    const a = S.map((x) => x.sz).sort((x, y) => x - y);
    return a[Math.floor(a.length * 0.7)];
  }

  // ---- lining the game's view up with the app's: the game's head turn at each frame it draws, against the app's at
  // that same moment (worked out between the two looks either side of it), so it works at any frame rate
  noteGameHead(q, t) {
    const H = this.gameHist;
    if (H.length && t <= H[H.length - 1].t) return;
    H.push({ t, h: headingOf(q), fy: forwardOf(q)[1] });
    while (H.length > 2 && t - H[0].t > 1) H.shift();
  }
  noteAppHead(q, t) {
    const a = { t, h: headingOf(q), fy: forwardOf(q)[1] }, b = this.lastApp;
    this.lastApp = a;
    if (!b || !(t > b.t) || t - b.t > 0.25) return;
    const dh = wrap(a.h - b.h), spin = dh / (t - b.t);
    if (Math.abs(a.fy) > 0.85 || Math.abs(b.fy) > 0.85) return;      // (looking straight up or down: no heading)
    for (const g of this.gameHist) {
      if (g.t <= b.t || g.t > t || Math.abs(g.fy) > 0.85) continue;
      this.gameAlign.feed(g.h, b.h + dh * (g.t - b.t) / (t - b.t), g.t, spin);
    }
  }

  // ---- the body at time t
  // head: the game's head { position, quaternion } (its camera, in the space you want the body in), or nothing (then
  // the body is in the app's room: x, z round the spot under the webcam, y up from the floor).
  pose(t = now(), head = null, out = makePose()) {
    const gq = head ? arr4(head.quaternion) : null, gp = head ? arr3(head.position) : null;
    if (gq) this.noteGameHead(gq, t);
    out.t = t;
    // your head's turn in the room: the game's own (exact, live), turned back by how the game's view is turned
    let roomQ = this.imuNow;
    let yawOff = 0;
    if (gq) {
      yawOff = this.gameAlign.ready ? this.gameAlign.offset : (this.imuNow ? wrap(headingOf(gq) - headingOf(this.imuNow)) : 0);
      roomQ = qmul(qyaw(-yawOff), gq);
    }
    out.aligned = this.camAlign.ready && (!gq || this.gameAlign.ready);
    const body = roomQ ? this.bodyAt(t, roomQ) : null;
    out.ready = !!(body && out.aligned);
    out.room.cameraYaw = this.cam.yaw; out.room.mirrored = this.mirror; out.room.yawOffset = yawOff;
    const eyes = body ? add(body.neck, qrot(roomQ, this.size.eyeOff)) : [0, this.size.eyes, 0];
    // room -> the game's space: round the game's head, turned the game's way
    const toGame = gq ? (p) => add(gp || [0, 0, 0], qrot(qyaw(yawOff), sub(p, eyes))) : (p) => p;
    const turnToGame = gq ? (q) => qmul(qyaw(yawOff), q) : (q) => q;
    setV(out.room.eyes, eyes);
    // how far your eyes have moved (leaning, stepping) since the "home" spot, in the game's directions: a game may add
    // this to its camera to let you walk round your room (the home spot is where you were when it first lined up)
    if (!this.home && out.ready) this.home = eyes.slice();
    const moved = this.home ? sub(eyes, this.home) : [0, 0, 0];
    setV(out.headMove, gq ? qrot(qyaw(yawOff), moved) : moved);
    out.head.seen = t - this.headSeenT < 0.4;
    out.head.confidence = body ? clamp(1 - Math.max(0, t - this.headSeenT - 0.4) / 2, 0, 1) : 0;
    setV(out.head.position, toGame(eyes));
    setQ(out.head.quaternion, gq || roomQ || [0, 0, 0, 1]);
    if (!body) { out.hands.left.seen = out.hands.right.seen = false; out.hands.left.confidence = out.hands.right.confidence = 0; return out; }
    setV(out.neck, toGame(body.neck));
    out.torso.yaw = wrap(body.yaw + yawOff);
    setQ(out.torso.quaternion, qyaw(out.torso.yaw));
    for (const side of ["left", "right"]) {
      const tr = this.hands[side], o = out.hands[side], arm = out.arms[side];
      const sgn = side === "right" ? 1 : -1;
      const S = sgn > 0 ? body.shR : body.shL;
      setV(arm.shoulder, toGame(S));
      const c = tr.confidence(t);
      o.confidence = c; o.seen = t - tr.seenT < 0.25;
      if (c <= 0 || !tr.pc) { arm.confidence = 0; continue; }
      let centre = tr.at(t, this.cam, this.tune.ahead);
      const W0 = this.wristOf(side, centre);
      // a hand further than the arm reaches: the shoulder comes forward up to 6 cm, then the wrist stays at full reach
      const reach = this.size.upper + this.size.fore;
      let Sx = S, W = W0;
      const over = len(sub(W0, S)) - reach;
      if (over > 0) Sx = madd(S, norm(sub(W0, S)), Math.min(over, 0.06));
      const pole = this.poleNow[side] || naturalPole(Sx, W, body.right, body.fwd, sgn);
      const E = twoBoneIK(Sx, W, this.size.upper, this.size.fore, pole);
      if (len(sub(W, Sx)) > reach) W = add(E, mul(norm(sub(W0, E)), this.size.fore));
      setV(arm.shoulder, toGame(Sx)); setV(arm.elbow, toGame(E)); setV(arm.wrist, toGame(W));
      arm.confidence = c;
      setV(o.position, toGame(centre));
      setV(o.wrist, toGame(W0));
      const q = tr.q || [0, 0, 0, 1];
      setQ(o.quaternion, turnToGame(q));
      o.grip = tr.grip; o.pinch = tr.pinch;
      for (let k = 0; k < 21; k++) setV(o.points[k], toGame(add(centre, qrot(q, tr.shape[k]))));
      // the arm's bones' turns (for a ready-made arm model: each bone along its own -z, the elbow bending round +x)
      const up = norm(sub(E, Sx)), lo = norm(sub(W, E));
      let bend = cross(up, lo);
      if (len(bend) < 1e-4) bend = qrot(qyaw(body.yaw), [sgn, 0, 0]);
      setQ(arm.upperQuaternion, turnToGame(boneTurn(up, bend)));
      setQ(arm.foreQuaternion, turnToGame(boneTurn(lo, bend)));
    }
    return out;
  }
}

// A bone pointing along `dir` (its -z), bending round `side` (its x).
function boneTurn(dir, side) {
  const z = mul(norm(dir), -1);
  let x = sub(side, mul(z, dot(side, z)));
  x = len(x) > 1e-6 ? norm(x) : norm(cross(UP, z));
  if (len(x) < 0.5) x = [1, 0, 0];
  return qbasis(x, cross(z, x), z);
}

const V = () => ({ x: 0, y: 0, z: 0 });
const Q = () => ({ x: 0, y: 0, z: 0, w: 1 });
function setV(o, p) { o.x = p[0]; o.y = p[1]; o.z = p[2]; }
function setQ(o, q) { o.x = q[0]; o.y = q[1]; o.z = q[2]; o.w = q[3]; }
function makeHand() { return { seen: false, confidence: 0, position: V(), wrist: V(), quaternion: Q(), grip: 0, pinch: 0, points: Array.from({ length: 21 }, V) }; }
function makeArm() { return { confidence: 0, shoulder: V(), elbow: V(), wrist: V(), upperQuaternion: Q(), foreQuaternion: Q() }; }
// What pose() gives back (made once and filled in each frame: plain { x, y, z } and { x, y, z, w }, which three.js's
// .copy() takes).
export function makePose() {
  return {
    t: 0, ready: false, aligned: false,
    head: { seen: false, confidence: 0, position: V(), quaternion: Q() },
    neck: V(),
    torso: { yaw: 0, quaternion: Q() },
    hands: { left: makeHand(), right: makeHand() },
    arms: { left: makeArm(), right: makeArm() },
    room: { eyes: V(), cameraYaw: 0, mirrored: false, yawOffset: 0 },
    headMove: V(),
  };
}

// ------------------------------------------------------------------------------------------------ the link
// The local link to the app: ws://127.0.0.1:47800 on the phone itself. Chrome (147+) asks you once per website to let
// it talk to apps on this device ("Local Network Access"): that question should come from a tap, so on a website that
// hasn't been allowed yet the link waits for your first tap (or call connect() from your own button).
async function loopbackPermission() {
  try {
    if (typeof navigator === "undefined" || !navigator.permissions) return "unknown";
    for (const name of ["loopback-network", "local-network-access", "local-network"]) {
      try { const r = await navigator.permissions.query({ name }); return r.state; } catch (e) { /* not this name */ }
    }
  } catch (e) {}
  return "unknown";
}
const pageIsLocal = () => typeof location !== "undefined" && /^(127\.|localhost$|\[::1\]$)/.test(location.hostname);

class Link {
  constructor(url, onMessage, onChange) {
    this.url = url; this.onMessage = onMessage; this.onChange = onChange;
    this.ws = null; this.state = "off"; this.fails = 0; this.timer = null; this.waiting = null; this.stopped = false;
    this.received = 0; this.opened = 0;
  }
  set(state) { if (state !== this.state) { this.state = state; if (this.onChange) this.onChange(state); } }
  async start(fromTap = false) {
    this.stopped = false;
    if (this.ws || this.state === "connecting") return;
    if (!fromTap && !pageIsLocal()) {
      const p = await loopbackPermission();
      if (p === "denied") { this.set("blocked"); this.later(5000, true); return; }
      if (p === "prompt") {
        this.set("tap");
        if (!this.waiting && typeof addEventListener !== "undefined") {
          this.waiting = () => { removeEventListener("pointerdown", this.waiting, true); removeEventListener("keydown", this.waiting, true); this.waiting = null; this.start(true); };
          addEventListener("pointerdown", this.waiting, true); addEventListener("keydown", this.waiting, true);
        }
        return;
      }
    }
    this.open();
  }
  open() {
    if (this.stopped || this.ws) return;
    let ws;
    try { ws = new WebSocket(this.url); } catch (e) { this.fails++; this.set("closed"); this.later(); return; }
    this.ws = ws; this.set("connecting");
    ws.onopen = () => {
      this.fails = 0; this.opened++;
      this.send({ t: "hello", v: PROTOCOL, who: typeof location !== "undefined" ? location.host : "?" });   // (first)
      this.set("open");
    };
    ws.onmessage = (e) => {
      this.received++;
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      this.onMessage(m, now());
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.fails++; this.set("closed"); this.later(); } };
    ws.onerror = () => {};
  }
  later(ms, recheck = false) {
    if (this.stopped || this.timer) return;
    const wait = ms || Math.min(3000, 400 * this.fails);
    this.timer = setTimeout(() => { this.timer = null; if (recheck) this.start(); else this.open(); }, wait);
  }
  send(obj) { if (this.ws && this.ws.readyState === 1) { try { this.ws.send(JSON.stringify(obj)); return true; } catch (e) {} } return false; }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; if (this.ws) { const w = this.ws; this.ws = null; try { w.close(); } catch (e) {} } this.set("off"); }
}

// ------------------------------------------------------------------------------------------------ BodyLink
// The one thing a game needs:
//   const body = new BodyLink();                    // links to the app (on a website: after your first tap)
//   const p = body.pose(t, { position: camera.position, quaternion: camera.quaternion });   // each frame
// p.hands.left.position, p.arms.right.elbow, p.head ... (see makePose); p.ready once it's all lined up.
// options: { url, settings: {...}, autoConnect: true, solver }  events: body.on("status" | "config" | "pic" | "look", fn)
export class BodyLink {
  constructor(opts = {}) {
    this.opts = opts;
    this.settings = { ...DEFAULTS, ...(opts.settings || {}) };
    this.solver = opts.solver || new BodySolver(this.settings);
    this.app = {};                    // the app's own news (camera, trackers, looks a second)
    this.handlers = {};
    this.out = makePose();
    this.picture = null;              // the newest small picture from the webcam (when asked for: want({ pic: true }))
    this.wanted = { pic: false };
    const url = opts.url || `ws://${this.settings.host}:${this.settings.port}/ws`;
    this.link = new Link(url, (m, t) => this.onMessage(m, t), () => { this.emit("status", this.status()); if (this.link.state === "open") this.send({ t: "want", ...this.wanted }); });
    if (opts.autoConnect !== false) this.connect();
  }
  connect() { this.link.start(); return this; }
  // (from your own button: counts as the tap Chrome wants)
  connectNow() { this.link.start(true); return this; }
  disconnect() { this.link.stop(); }
  on(name, fn) { (this.handlers[name] || (this.handlers[name] = [])).push(fn); return () => { this.handlers[name] = this.handlers[name].filter((f) => f !== fn); }; }
  emit(name, ...a) { for (const f of this.handlers[name] || []) { try { f(...a); } catch (e) { console.error("[bodylink " + name + "]", e); } } }
  send(obj) { return this.link.send(obj); }
  onMessage(m, t) {
    if (!m || typeof m !== "object") return;
    if (m.t === "m") { this.solver.feed(m, t); this.emit("look", m, t); }
    else if (m.t === "config") {
      if (m.settings && typeof m.settings === "object") { Object.assign(this.settings, m.settings); this.solver.configure(this.settings); }
      this.emit("config", this.settings);
    } else if (m.t === "status") { this.app = m; this.emit("status", this.status()); }
    else if (m.t === "pic") { this.picture = { jpg: m.jpg, w: m.w, h: m.h, t }; this.emit("pic", this.picture); }
    else this.emit("message", m, t);
  }
  // The body now (or at time t: seconds, performance.now() / 1000), round the game's head.
  pose(t, head) { return this.solver.pose(t == null ? now() : t, head || null, this.out); }
  // Change settings: kept by the app (every game gets them), used here at once.
  set(patch) {
    Object.assign(this.settings, patch);
    this.solver.configure(this.settings);
    this.send({ t: "set", settings: patch });
  }
  want(w) { Object.assign(this.wanted, w); this.send({ t: "want", ...this.wanted }); }
  // The game turned its "ahead" (recentred): line up again at once.
  recenter() { this.solver.gameAlign.reset(); }
  // Where you stand now becomes "home" for pose().headMove.
  setHome() { this.solver.home = null; }
  // Stand under the camera, both arms straight out (to the sides or in front); measures your hands and arms.
  async calibrate(seconds = 2.5) {
    const r = await this.solver.startCalibration(seconds);
    if (r.ok) this.set({ handScale: r.handScale, armScale: r.armScale, headSizeRef: r.headSizeRef });
    return r;
  }
  // How it's going, in words (for a start screen or a debug line).
  status() {
    const L = this.link.state, a = this.app, s = this.solver.stats;
    const linkText = {
      off: "not linked", tap: "tap the screen to link to the BodyLink app (Chrome will ask to allow it)",
      connecting: "looking for the BodyLink app…", open: "linked",
      closed: this.link.fails > 2 ? "can't reach the BodyLink app: is it open, with the webcam plugged in?" : "looking for the BodyLink app…",
      blocked: "Chrome blocked the link: allow this site to reach apps on this device (Site settings)",
    }[L] || L;
    const parts = ["BodyLink: " + linkText];
    if (L === "open") {
      if (a.camera) parts.push(a.camera);
      if (s.rate) parts.push(Math.round(s.rate) + " looks/s");
      parts.push("hands " + (s.handRate ? (s.handRate / Math.max(1, s.rate)).toFixed(1) : "0"));
      parts.push(this.solver.camAlign.ready ? "headset seen" : "looking for your red headset");
    }
    return { link: L, app: a, text: parts.join(" · "), ready: this.out.ready, stats: s };
  }
}
