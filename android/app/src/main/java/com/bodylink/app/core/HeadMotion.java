package com.bodylink.app.core;

/**
 * Your head's turn, from the phone's motion sensor (the phone in the holder IS your head), kept for the last second
 * or so, so each webcam picture can be paired with how your head was turned when it was taken.
 * <p>
 * Android gives the phone's turn (its "game rotation vector": no compass, so it doesn't jump near metal, and "ahead"
 * is wherever it started) in its own terms: x east, y north, z up, the phone's screen facing +z. The pages use
 * three.js's terms: x right, y up, z towards your back; and a head looks along its own -z with its own +y up.
 * The phone lies on its side in the holder, its back (-z) looking where you look; which of its edges is up is taken
 * from gravity (whichever edge points most upwards), so it doesn't matter which way round it went in.
 * Quaternions are float[4] {x, y, z, w}. Pure Java (no Android).
 */
public final class HeadMotion {
    private static final int N = 512;
    private final long[] times = new long[N];
    private final float[][] quats = new float[N][4];
    private int count, next;
    // which of the phone's edges is your head's "up": 0 = +x, 1 = +y, 2 = -x, 3 = -y (phone axes)
    private int upEdge = 0;
    public volatile long samples;

    // Android's world (x east, y north, z up) -> the room (x right, y up, z back): a turn of -90 degrees round x
    private static final float[] WORLD_TO_ROOM = {(float) -Math.sqrt(0.5), 0f, 0f, (float) Math.sqrt(0.5)};

    /** A reading from the sensor: its values (x, y, z[, w]) and when it was taken (ns, elapsedRealtimeNanos). */
    public synchronized void add(float[] values, long timeNs) {
        float[] q = headFromRotationVector(values);
        if (q == null) return;
        if (count > 0 && timeNs <= times[(next + N - 1) % N]) return;    // (out of order)
        times[next] = timeNs;
        System.arraycopy(q, 0, quats[next], 0, 4);
        next = (next + 1) % N;
        if (count < N) count++;
        samples++;
    }

    /** Your head's turn (room) from a rotation vector reading; or null if it isn't one. */
    public float[] headFromRotationVector(float[] v) {
        if (v == null || v.length < 3) return null;
        float x = v[0], y = v[1], z = v[2];
        float w = v.length > 3 ? v[3] : (float) Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
        float[] phone = normalize(new float[]{x, y, z, w});
        if (phone == null) return null;
        // which edge of the phone points most upwards (Android's z is up): with a little stickiness, so it doesn't
        // flip back and forth when you look straight up or down
        float[][] edges = {{1, 0, 0}, {0, 1, 0}, {-1, 0, 0}, {0, -1, 0}};
        float best = -2, cur = rotate(phone, edges[upEdge])[2];
        int bestEdge = upEdge;
        for (int e = 0; e < 4; e++) {
            float up = rotate(phone, edges[e])[2];
            if (up > best) {
                best = up;
                bestEdge = e;
            }
        }
        if (bestEdge != upEdge && best > cur + 0.35f) upEdge = bestEdge;
        // the head's own axes in the phone's terms: up = that edge, back (+z) = the screen's side, right = up x back
        float[] q = mul(mul(WORLD_TO_ROOM, phone), aboutZ(upEdge));
        return normalize(q);
    }

    // a turn round the phone's z axis that brings the head's +y onto the chosen edge (+x: -90 degrees, +y: 0, ...)
    private static float[] aboutZ(int edge) {
        double a = edge == 0 ? -Math.PI / 2 : edge == 1 ? 0 : edge == 2 ? Math.PI / 2 : Math.PI;
        return new float[]{0, 0, (float) Math.sin(a / 2), (float) Math.cos(a / 2)};
    }

    /** The newest turn, or null. */
    public synchronized float[] latest() {
        if (count == 0) return null;
        return quats[(next + N - 1) % N].clone();
    }

    public synchronized long latestTime() {
        return count == 0 ? 0 : times[(next + N - 1) % N];
    }

    /** The turn at time t (ns): between the two readings round it; the oldest or newest if t is outside. */
    public synchronized float[] at(long t) {
        if (count == 0) return null;
        int newest = (next + N - 1) % N, oldest = (next + N - count) % N;
        if (t >= times[newest]) return quats[newest].clone();
        if (t <= times[oldest]) return quats[oldest].clone();
        // binary search over the ring, in age order
        int lo = 0, hi = count - 1;                         // positions from the oldest
        while (hi - lo > 1) {
            int mid = (lo + hi) >>> 1;
            if (times[(oldest + mid) % N] <= t) lo = mid;
            else hi = mid;
        }
        int a = (oldest + lo) % N, b = (oldest + hi) % N;
        float k = (float) (t - times[a]) / Math.max(1, times[b] - times[a]);
        return slerp(quats[a], quats[b], k);
    }

    // ---- quaternion helpers
    public static float[] mul(float[] a, float[] b) {
        return new float[]{
                a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
                a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
                a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
                a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]};
    }

    public static float[] rotate(float[] q, float[] p) {
        float x = q[0], y = q[1], z = q[2], w = q[3];
        float tx = 2 * (y * p[2] - z * p[1]), ty = 2 * (z * p[0] - x * p[2]), tz = 2 * (x * p[1] - y * p[0]);
        return new float[]{p[0] + w * tx + (y * tz - z * ty), p[1] + w * ty + (z * tx - x * tz), p[2] + w * tz + (x * ty - y * tx)};
    }

    public static float[] normalize(float[] q) {
        double l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
        if (!(l > 1e-6) || Double.isNaN(l)) return null;
        return new float[]{(float) (q[0] / l), (float) (q[1] / l), (float) (q[2] / l), (float) (q[3] / l)};
    }

    public static float[] slerp(float[] a, float[] b, float t) {
        double c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
        float[] bb = b;
        if (c < 0) {
            c = -c;
            bb = new float[]{-b[0], -b[1], -b[2], -b[3]};
        }
        double wa, wb;
        if (c > 0.9995) {
            wa = 1 - t;
            wb = t;
        } else {
            double th = Math.acos(c), s = Math.sin(th);
            wa = Math.sin((1 - t) * th) / s;
            wb = Math.sin(t * th) / s;
        }
        float[] o = {(float) (a[0] * wa + bb[0] * wb), (float) (a[1] * wa + bb[1] * wb), (float) (a[2] * wa + bb[2] * wb), (float) (a[3] * wa + bb[3] * wb)};
        float[] n = normalize(o);
        return n != null ? n : a.clone();
    }

    /** Which way a head turn faces on the ground (radians, + to the left, 0 = -z), as the pages work it out. */
    public static double heading(float[] q) {
        float[] f = rotate(q, new float[]{0, 0, -1});
        return Math.atan2(-f[0], -f[2]);
    }
}
