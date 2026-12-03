// Makes the pictures the Java headset finder is checked on (tests/java/fixtures): each picture as raw RGB bytes, and
// what the original JavaScript finder (tests/ref/overhead_ref.js) says about it, in expected.json.
import { headFromPicture } from "../ref/overhead_ref.js";
import { writeFileSync, mkdirSync } from "node:fs";
import { rng } from "../sim/world.js";
const dir = new URL("./fixtures/", import.meta.url);
mkdirSync(dir, { recursive: true });

// (the Zombie Shooter's own test pictures: a wooden floor, you in a light shirt, your dark hair, the red headset)
function picture(facing, at = [40, 30], extras = []) {
  const w = 80, h = 60, px = new Uint8Array(w * h * 4);
  const fx = -Math.sin(facing), fy = -Math.cos(facing);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let c = [196, 156, 112];
    const rx = x - at[0], ry = y - at[1];
    const along = rx * fx + ry * fy, side = -rx * fy + ry * fx;
    if (along * along / 196 + side * side / 400 < 1) c = [150, 200, 220];
    if (along * along / 64 + side * side / 49 < 1) c = [24, 20, 18];
    if (along > 4 && along < 9 && Math.abs(side) < 8) c = [205, 38, 36];
    for (const e of extras) if (Math.hypot(x - e.at[0], y - e.at[1]) < e.r) c = e.c;
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  }
  return { px, w, h };
}
function finePicture(facing, cx = 80.6, cy = 59.2, noise = 0, seed = 1, arms = false) {
  const R = rng(seed);
  const S = 2, W = 160 * S, H = 120 * S, big = new Float32Array(W * H * 3);
  const fx = -Math.sin(facing), fy = -Math.cos(facing);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const rx = (x + 0.5) / S - cx, ry = (y + 0.5) / S - cy;
    const along = rx * fx + ry * fy, side = -rx * fy + ry * fx;
    let c = [196, 156, 112];
    if ((along / 13) ** 2 + (side / 22) ** 2 < 1) c = [150, 200, 220];
    // (arms reaching forward from the shoulders, with hands: skin, a bit red)
    if (arms && along > 0 && along < 34 && Math.abs(Math.abs(side) - 16 + along * 0.25) < 3.2) c = [214, 160, 130];
    if ((along / 8.5) ** 2 + (side / 7.5) ** 2 < 1) c = [24, 20, 18];
    if (along > 4.5 && along < 10 && Math.abs(side) < 8) c = [205, 38, 36];
    big.set(c, (y * W + x) * 3);
  }
  const px = new Uint8Array(160 * 120 * 4);
  for (let y = 0; y < 120; y++) for (let x = 0; x < 160; x++) {
    const o = (y * 160 + x) * 4;
    for (let ch = 0; ch < 3; ch++) {
      let v = 0;
      for (let j = 0; j < S; j++) for (let k = 0; k < S; k++) v += big[((y * S + j) * W + x * S + k) * 3 + ch];
      px[o + ch] = Math.max(0, Math.min(255, Math.round(v / S / S + (noise ? R.gauss() * noise : 0))));
    }
    px[o + 3] = 255;
  }
  return { px, w: 160, h: 120 };
}
const cases = [];
for (let a = -180; a < 180; a += 30) cases.push(["small_" + a, picture(a * Math.PI / 180)]);
cases.push(["small_redtoy", picture(0.3, [40, 30], [{ at: [68, 50], r: 3, c: [210, 40, 40] }])]);
for (let a = -180; a < 180; a += 20) cases.push(["fine_" + a, finePicture(a * Math.PI / 180)]);
for (let a = -170; a < 180; a += 40) cases.push(["noisy_" + a, finePicture(a * Math.PI / 180, 60 + a / 9, 50 + a / 12, 9, a + 500, true)]);
const none = picture(0.4); for (let i = 0; i < none.px.length; i += 4) if (none.px[i] === 205) none.px[i] = 24;
cases.push(["none_noredbox", none]);
cases.push(["none_floor", { px: new Uint8Array(80 * 60 * 4).fill(180), w: 80, h: 60 }]);
const expected = {};
for (const [name, { px, w, h }] of cases) {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; }
  writeFileSync(new URL(name + ".rgb", dir), rgb);
  const r = headFromPicture(px, w, h);
  expected[name] = { w, h, result: r ? { x: r.x, y: r.y, dx: r.dx, dy: r.dy, size: r.size, red: r.red, dark: r.dark, heading: r.heading } : null };
}
writeFileSync(new URL("expected.json", dir), JSON.stringify(expected, null, 1));
const found = Object.values(expected).filter((e) => e.result).length;
console.log("pictures:", cases.length, "with a headset found:", found);
