package com.bodylink.app.core;

import java.util.List;

/**
 * The app's messages to the pages (JSON text), written by hand: short, quick, and exactly what web/bodylink.js reads.
 * <pre>
 * { t: "m", n, age, w, h,                   one look: n counts them; age = ms from the picture being taken to now
 *   hands: [{ lm: [x, y] x 21, wl: [x, y, z] x 21, hd: "Left" | "Right", hs }],
 *   head: { x, y, dx, dy, sz, red, dark },  the headset (HeadsetFinder), or absent
 *   pose: { lm: [x, y, vis] x 33, wl: [x, y, z] x 33 },   the body tracker, now and then, or absent
 *   imu: [x, y, z, w], imuNow: [x, y, z, w], lat }         your head's turn when the picture was taken, and now
 * </pre>
 * Pure Java (no Android).
 */
public final class Wire {
    private Wire() {
    }

    /** One hand as MediaPipe gave it: lm 42 numbers (x, y in 0..1), wl 63 (metres), its "Left"/"Right" and how sure. */
    public static final class Hand {
        public final float[] lm, wl;
        public final String label;
        public final float score;

        public Hand(float[] lm, float[] wl, String label, float score) {
            this.lm = lm;
            this.wl = wl;
            this.label = label;
            this.score = score;
        }
    }

    public static String look(long n, double ageMs, int w, int h, List<Hand> hands, HeadsetFinder.Head head,
                              float[] poseLm, float[] poseWl, float[] imu, float[] imuNow, double latMs) {
        StringBuilder s = new StringBuilder(4096);
        s.append("{\"t\":\"m\",\"n\":").append(n);
        s.append(",\"age\":");
        num(s, ageMs, 1);
        s.append(",\"w\":").append(w).append(",\"h\":").append(h);
        s.append(",\"hands\":[");
        if (hands != null) {
            for (int i = 0; i < hands.size(); i++) {
                Hand hd = hands.get(i);
                if (i > 0) s.append(',');
                s.append("{\"lm\":");
                arr(s, hd.lm, 5);
                s.append(",\"wl\":");
                arr(s, hd.wl, 5);
                s.append(",\"hd\":").append(quote(hd.label)).append(",\"hs\":");
                num(s, hd.score, 3);
                s.append('}');
            }
        }
        s.append(']');
        if (head != null) {
            s.append(",\"head\":{\"x\":");
            num(s, head.x, 4);
            s.append(",\"y\":");
            num(s, head.y, 4);
            s.append(",\"dx\":");
            num(s, head.dx, 4);
            s.append(",\"dy\":");
            num(s, head.dy, 4);
            s.append(",\"sz\":");
            num(s, head.size, 4);
            s.append(",\"red\":").append(head.red).append(",\"dark\":").append(head.dark).append('}');
        }
        if (poseLm != null && poseWl != null) {
            s.append(",\"pose\":{\"lm\":");
            arr(s, poseLm, 4);
            s.append(",\"wl\":");
            arr(s, poseWl, 4);
            s.append('}');
        }
        if (imu != null) {
            s.append(",\"imu\":");
            arr(s, imu, 5);
        }
        if (imuNow != null) {
            s.append(",\"imuNow\":");
            arr(s, imuNow, 5);
        }
        s.append(",\"lat\":");
        num(s, latMs, 1);
        s.append('}');
        return s.toString();
    }

    static void arr(StringBuilder s, float[] a, int decimals) {
        s.append('[');
        for (int i = 0; i < a.length; i++) {
            if (i > 0) s.append(',');
            num(s, a[i], decimals);
        }
        s.append(']');
    }

    // A number with a fixed count of decimals and no exponent ("1e-5" is valid JSON, but this keeps the text short).
    // NaN and infinities (never valid JSON) become 0.
    public static void num(StringBuilder s, double v, int decimals) {
        if (Double.isNaN(v) || Double.isInfinite(v)) v = 0;
        long scale = 1;
        for (int i = 0; i < decimals; i++) scale *= 10;
        long i = Math.round(Math.abs(v) * scale);
        if (v < 0 && i != 0) s.append('-');
        s.append(i / scale);
        if (decimals > 0) {
            s.append('.');
            String f = Long.toString(i % scale);
            for (int k = f.length(); k < decimals; k++) s.append('0');
            s.append(f);
        }
    }

    public static String quote(String text) {
        StringBuilder s = new StringBuilder("\"");
        for (char c : (text == null ? "" : text).toCharArray()) {
            if (c == '"' || c == '\\') s.append('\\').append(c);
            else if (c < 0x20) s.append(' ');
            else s.append(c);
        }
        return s.append('"').toString();
    }
}
