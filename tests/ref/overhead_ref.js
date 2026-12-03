// ==== tests/ref/overhead_ref.js :: The Zombie Shooter's headset finder (src/game/overhead.js, v3.1), copied
// unchanged as the reference the app's Java copy (HeadsetFinder) is checked against (tests/java). It was checked on
// a real ceiling-webcam video in the Zombie Shooter; this file is only for the tests.

export function headFromPicture(px, w, h) {
  const n = w * h, red = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    red[i] = r >= 95 && r >= 1.5 * g + 12 && r >= 1.5 * b + 12 ? 1 : 0;   // a strong red (the headset)
  }
  // the biggest patch of red (a red bit on the blaster, or a red toy, is smaller)
  const seen = new Int32Array(n).fill(-1), stack = [];
  let best = null;
  for (let s = 0; s < n; s++) {
    if (!red[s] || seen[s] >= 0) continue;
    const id = s;
    let count = 0, sx = 0, sy = 0;
    stack.push(s); seen[s] = id;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0;
      count++; sx += x; sy += y;
      if (x > 0 && red[i - 1] && seen[i - 1] < 0) { seen[i - 1] = id; stack.push(i - 1); }
      if (x < w - 1 && red[i + 1] && seen[i + 1] < 0) { seen[i + 1] = id; stack.push(i + 1); }
      if (y > 0 && red[i - w] && seen[i - w] < 0) { seen[i - w] = id; stack.push(i - w); }
      if (y < h - 1 && red[i + w] && seen[i + w] < 0) { seen[i + w] = id; stack.push(i + w); }
    }
    if (!best || count > best.count) best = { id, count, cx: sx / count, cy: sy / count };
  }
  if (!best || best.count < n * 0.0025) return null;                // (too small to be the headset)
  // its spread, and its shape: the headset is wider (side to side) than it is deep (front to back)
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    if (seen[i] !== best.id) continue;
    const ex = i % w - best.cx, ey = ((i / w) | 0) - best.cy;
    sxx += ex * ex; syy += ey * ey; sxy += ex * ey;
  }
  sxx /= best.count; syy /= best.count; sxy /= best.count;
  const rr = Math.sqrt(sxx + syy) + 0.5;                             // how big it is (its spread, in pixels)
  const tr = sxx + syy, det = sxx * syy - sxy * sxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const long = tr / 2 + disc, short = Math.max(1e-6, tr / 2 - disc);
  const axis = Math.atan2(long - sxx, sxy || 1e-9);                  // (the direction of its long side)
  // the dark hair (and the headset's black straps) right round it: behind the box, the way you face
  const reach = 2.4 * rr;
  let dark = 0, hx = 0, hy = 0;
  for (let y = Math.max(0, Math.floor(best.cy - reach)); y <= Math.min(h - 1, Math.ceil(best.cy + reach)); y++) {
    for (let x = Math.max(0, Math.floor(best.cx - reach)); x <= Math.min(w - 1, Math.ceil(best.cx + reach)); x++) {
      if ((x - best.cx) ** 2 + (y - best.cy) ** 2 > reach * reach) continue;
      const i = y * w + x, r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
      if (Math.max(r, g, b) < 60) { dark++; hx += x; hy += y; }
    }
  }
  if (dark < best.count * 0.25) return null;
  hx /= dark; hy /= dark;
  const vx = best.cx - hx, vy = best.cy - hy, len = Math.hypot(vx, vy);
  if (len < 0.35 * rr) return null;                                  // (straight down on a round blob: no way to tell)
  // which way: from the hair to the headset; and, when its shape is clear, square to its long side (more exact: the
  // hair's middle moves about with the straps, your arms and the light)
  let dx = vx / len, dy = vy / len;
  if (long / short > 2.2) {
    let nx = -Math.sin(axis), ny = Math.cos(axis);
    if (nx * dx + ny * dy < 0) { nx = -nx; ny = -ny; }
    if (nx * dx + ny * dy > 0.5) { dx = nx; dy = ny; }               // (only if the two roughly agree)
  }
  // in the room as the camera sees it: the picture's right is +x, its down is +z (behind); so its up is ahead (0)
  return { x: (hx + 0.5) / w, y: (hy + 0.5) / h, dx, dy, heading: Math.atan2(-dx, -dy), size: (2 * rr) / w, red: best.count, dark };
}
