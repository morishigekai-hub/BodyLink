package com.bodylink.app.core;

/**
 * Your head, seen from the ceiling: the red headset (the Cardboard-style holder) in front of your dark hair.
 * The box is in front of the hair, so the line from the hair to the box is the way your head faces in the picture.
 * <p>
 * A faithful copy of the Zombie Shooter's headFromPicture (game/overhead.js, v3.1), which was checked on a real
 * ceiling-webcam video (found whenever the headset was in view and not covered); tests/java checks this copy gives the same
 * answers as the original on the same pictures. It runs on every webcam picture, shrunk to 160 × 120 (at that size the
 * facing was read within about 2 degrees; at 80 × 60, 6).
 * Pure Java (no Android).
 */
public final class HeadsetFinder {
    /** What was found. x, y: the middle of your head (0..1 across and down); dx, dy: which way it faces in the
     *  picture (a unit vector, x right, y down); size: the headset's size (0..1 of the picture's width); red, dark:
     *  how many pixels of each it saw. */
    public static final class Head {
        public float x, y, dx, dy, size;
        public int red, dark;
    }

    private int[] seen = new int[0];
    private int[] stack = new int[0];
    private byte[] redMask = new byte[0];

    /** rgb: 3 bytes a pixel (r, g, b), w × h. Returns null if no headset is there. */
    public Head find(byte[] rgb, int w, int h) {
        final int n = w * h;
        if (seen.length < n) {
            seen = new int[n];
            stack = new int[n];
            redMask = new byte[n];
        }
        for (int i = 0; i < n; i++) {
            int r = rgb[i * 3] & 0xff, g = rgb[i * 3 + 1] & 0xff, b = rgb[i * 3 + 2] & 0xff;
            redMask[i] = (byte) (r >= 95 && r >= 1.5 * g + 12 && r >= 1.5 * b + 12 ? 1 : 0);   // a strong red
            seen[i] = -1;
        }
        // the biggest patch of red (a red bit on a blaster, or a red toy, is smaller)
        int bestId = -1, bestCount = 0;
        double bestCx = 0, bestCy = 0;
        for (int s = 0; s < n; s++) {
            if (redMask[s] == 0 || seen[s] >= 0) continue;
            int count = 0, sp = 0;
            double sx = 0, sy = 0;
            stack[sp++] = s;
            seen[s] = s;
            while (sp > 0) {
                int i = stack[--sp], x = i % w, y = i / w;
                count++;
                sx += x;
                sy += y;
                if (x > 0 && redMask[i - 1] != 0 && seen[i - 1] < 0) { seen[i - 1] = s; stack[sp++] = i - 1; }
                if (x < w - 1 && redMask[i + 1] != 0 && seen[i + 1] < 0) { seen[i + 1] = s; stack[sp++] = i + 1; }
                if (y > 0 && redMask[i - w] != 0 && seen[i - w] < 0) { seen[i - w] = s; stack[sp++] = i - w; }
                if (y < h - 1 && redMask[i + w] != 0 && seen[i + w] < 0) { seen[i + w] = s; stack[sp++] = i + w; }
            }
            if (bestId < 0 || count > bestCount) {
                bestId = s;
                bestCount = count;
                bestCx = sx / count;
                bestCy = sy / count;
            }
        }
        if (bestId < 0 || bestCount < n * 0.0025) return null;          // (too small to be the headset)
        // its spread, and its shape: the headset is wider (side to side) than it is deep (front to back)
        double sxx = 0, syy = 0, sxy = 0;
        for (int i = 0; i < n; i++) {
            if (seen[i] != bestId) continue;
            double ex = i % w - bestCx, ey = i / w - bestCy;
            sxx += ex * ex;
            syy += ey * ey;
            sxy += ex * ey;
        }
        sxx /= bestCount;
        syy /= bestCount;
        sxy /= bestCount;
        double rr = Math.sqrt(sxx + syy) + 0.5;                          // how big it is (its spread, in pixels)
        double tr = sxx + syy, det = sxx * syy - sxy * sxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
        double lng = tr / 2 + disc, shrt = Math.max(1e-6, tr / 2 - disc);
        double axis = Math.atan2(lng - sxx, sxy != 0 ? sxy : 1e-9);       // (the direction of its long side)
        // the dark hair (and the headset's black straps) right round it: behind the box, the way you face
        double reach = 2.4 * rr;
        int dark = 0;
        double hx = 0, hy = 0;
        int y0 = (int) Math.max(0, Math.floor(bestCy - reach)), y1 = (int) Math.min(h - 1, Math.ceil(bestCy + reach));
        int x0 = (int) Math.max(0, Math.floor(bestCx - reach)), x1 = (int) Math.min(w - 1, Math.ceil(bestCx + reach));
        for (int y = y0; y <= y1; y++) {
            for (int x = x0; x <= x1; x++) {
                if ((x - bestCx) * (x - bestCx) + (y - bestCy) * (y - bestCy) > reach * reach) continue;
                int i = y * w + x, r = rgb[i * 3] & 0xff, g = rgb[i * 3 + 1] & 0xff, b = rgb[i * 3 + 2] & 0xff;
                if (Math.max(r, Math.max(g, b)) < 60) {
                    dark++;
                    hx += x;
                    hy += y;
                }
            }
        }
        if (dark < bestCount * 0.25) return null;
        hx /= dark;
        hy /= dark;
        double vx = bestCx - hx, vy = bestCy - hy, len = Math.hypot(vx, vy);
        if (len < 0.35 * rr) return null;                                // (straight down on a round blob: no way to tell)
        // which way: from the hair to the headset; and, when its shape is clear, square to its long side (more exact)
        double dx = vx / len, dy = vy / len;
        if (lng / shrt > 2.2) {
            double nx = -Math.sin(axis), ny = Math.cos(axis);
            if (nx * dx + ny * dy < 0) {
                nx = -nx;
                ny = -ny;
            }
            if (nx * dx + ny * dy > 0.5) {
                dx = nx;
                dy = ny;
            }
        }
        Head out = new Head();
        out.x = (float) ((hx + 0.5) / w);
        out.y = (float) ((hy + 0.5) / h);
        out.dx = (float) dx;
        out.dy = (float) dy;
        out.size = (float) ((2 * rr) / w);
        out.red = bestCount;
        out.dark = dark;
        return out;
    }

    /**
     * Shrinks a big RGBX picture (4 bytes a pixel, as the webcam library hands it over) to a small RGB one, each small
     * pixel the average of the big pixels it covers (steadier than picking one).
     */
    public static void shrink(byte[] rgbx, int bw, int bh, byte[] out, int w, int h) {
        for (int y = 0; y < h; y++) {
            int ya = y * bh / h, yb = Math.max(ya + 1, (y + 1) * bh / h);
            for (int x = 0; x < w; x++) {
                int xa = x * bw / w, xb = Math.max(xa + 1, (x + 1) * bw / w);
                int r = 0, g = 0, b = 0, c = 0;
                for (int yy = ya; yy < yb; yy++) {
                    int row = yy * bw;
                    for (int xx = xa; xx < xb; xx++) {
                        int i = (row + xx) * 4;
                        r += rgbx[i] & 0xff;
                        g += rgbx[i + 1] & 0xff;
                        b += rgbx[i + 2] & 0xff;
                        c++;
                    }
                }
                int o = (y * w + x) * 3;
                out[o] = (byte) (r / c);
                out[o + 1] = (byte) (g / c);
                out[o + 2] = (byte) (b / c);
            }
        }
    }
}
