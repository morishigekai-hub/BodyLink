import com.bodylink.app.core.*;

import java.nio.file.*;
import java.util.*;

/** The app's pure-Java parts, checked on a computer (run by tests/java/run.sh, and by GitHub before each build). */
public class CoreTest {
    static int passed, failed;

    static void check(boolean ok, String what) {
        if (ok) passed++;
        else {
            failed++;
            System.out.println("FAIL: " + what);
        }
    }

    static boolean near(double a, double b, double tol) {
        return Math.abs(a - b) <= tol;
    }

    public static void main(String[] args) throws Exception {
        String root = args.length > 0 ? args[0] : ".";
        headset(Paths.get(root, "tests/java/fixtures"));
        shrink();
        motion();
        wire();
        json();
        settings();
        server();
        System.out.println("java: " + passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // The Java headset finder gives exactly what the original JavaScript one does on the same pictures.
    @SuppressWarnings("unchecked")
    static void headset(Path dir) throws Exception {
        Map<String, Object> expected = MiniJson.object(new String(Files.readAllBytes(dir.resolve("expected.json")), "UTF-8"));
        check(expected != null && expected.size() > 30, "fixtures present");
        HeadsetFinder f = new HeadsetFinder();
        int same = 0;
        for (Map.Entry<String, Object> e : expected.entrySet()) {
            Map<String, Object> want = (Map<String, Object>) e.getValue();
            int w = ((Number) want.get("w")).intValue(), h = ((Number) want.get("h")).intValue();
            byte[] rgb = Files.readAllBytes(dir.resolve(e.getKey() + ".rgb"));
            HeadsetFinder.Head got = f.find(rgb, w, h);
            Map<String, Object> r = (Map<String, Object>) want.get("result");
            if (r == null) {
                check(got == null, e.getKey() + ": nothing should be found");
                if (got == null) same++;
                continue;
            }
            boolean ok = got != null
                    && near(got.x, ((Number) r.get("x")).doubleValue(), 1e-4) && near(got.y, ((Number) r.get("y")).doubleValue(), 1e-4)
                    && near(got.dx, ((Number) r.get("dx")).doubleValue(), 1e-4) && near(got.dy, ((Number) r.get("dy")).doubleValue(), 1e-4)
                    && near(got.size, ((Number) r.get("size")).doubleValue(), 1e-4)
                    && got.red == ((Number) r.get("red")).intValue() && got.dark == ((Number) r.get("dark")).intValue();
            check(ok, e.getKey() + ": java " + (got == null ? "null" : got.x + "," + got.y + " " + got.dx + "," + got.dy + " red " + got.red + " dark " + got.dark) + " vs js " + r);
            if (ok) same++;
        }
        System.out.println("headset finder: " + same + "/" + expected.size() + " pictures exactly as the original");
    }

    // Shrinking a webcam picture: each small pixel is the average of the big ones it covers.
    static void shrink() {
        int bw = 8, bh = 4;
        byte[] big = new byte[bw * bh * 4];
        for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) {
            int i = (y * bw + x) * 4;
            big[i] = (byte) (x < 4 ? 200 : 0);
            big[i + 1] = (byte) (y * 60);
            big[i + 2] = (byte) 250;
            big[i + 3] = (byte) 255;
        }
        byte[] small = new byte[2 * 2 * 3];
        HeadsetFinder.shrink(big, bw, bh, small, 2, 2);
        check((small[0] & 0xff) == 200 && (small[3] & 0xff) == 0, "shrink: left half red, right half not");
        check((small[1] & 0xff) == 30 && (small[7] & 0xff) == 150, "shrink: green averaged down the rows");
        check((small[2] & 0xff) == 250, "shrink: blue kept (values over 127 don't go negative)");
    }

    static float[] rv(double ax, double ay, double az, double angle) {   // a rotation vector reading (x, y, z, w)
        double l = Math.sqrt(ax * ax + ay * ay + az * az), s = Math.sin(angle / 2);
        return new float[]{(float) (ax / l * s), (float) (ay / l * s), (float) (az / l * s), (float) Math.cos(angle / 2)};
    }

    // The phone's turn -> your head's turn in the room, whichever way round the phone sits in the holder.
    static void motion() {
        // Android: x east, y north, z up. The phone in the holder: on its side, screen to your eyes, back looking north.
        // That is: from flat on a table (screen up), tipped up 90 degrees round x (its back now faces north), then
        // turned 90 degrees round its own z (on its side, its top to the left).
        float[] upright = rv(1, 0, 0, Math.PI / 2);
        float[] side = HeadMotion.mul(upright, rv(0, 0, 1, Math.PI / 2));       // landscape, top edge to the left
        float[] side2 = HeadMotion.mul(upright, rv(0, 0, 1, -Math.PI / 2));     // landscape the other way round
        for (float[] phone : new float[][]{side, side2, upright}) {
            HeadMotion m = new HeadMotion();
            float[] q = m.headFromRotationVector(phone);
            float[] fwd = HeadMotion.rotate(q, new float[]{0, 0, -1}), up = HeadMotion.rotate(q, new float[]{0, 1, 0});
            check(near(fwd[2], -1, 1e-4) && near(up[1], 1, 1e-4), "looking north, level: forward -z, up +y (got fwd "
                    + Arrays.toString(fwd) + " up " + Arrays.toString(up) + ")");
        }
        // turning your head left (anticlockwise seen from above) turns the heading positive, like the pages'
        HeadMotion m = new HeadMotion();
        double h0 = HeadMotion.heading(m.headFromRotationVector(side));
        float[] left = HeadMotion.mul(rv(0, 0, 1, 0.5), side);                  // 0.5 rad round world up
        double h1 = HeadMotion.heading(m.headFromRotationVector(left));
        check(near(h1 - h0, 0.5, 1e-4), "heading +0.5 after turning left 0.5 rad (got " + (h1 - h0) + ")");
        // looking down 30 degrees: forward dips, heading stays
        float[] down = HeadMotion.mul(rv(1, 0, 0, -0.5236), side);              // round world east (your right)
        float[] q = m.headFromRotationVector(down);
        float[] fwd = HeadMotion.rotate(q, new float[]{0, 0, -1});
        check(near(fwd[1], -0.5, 1e-3) && near(HeadMotion.heading(q), h0, 1e-3), "looking down 30 degrees: forward y -0.5 (got " + fwd[1] + ")");
        // the history: in between two readings, halfway; outside, the end ones
        HeadMotion hist = new HeadMotion();
        hist.add(side, 1_000_000_000L);
        hist.add(left, 1_100_000_000L);
        double mid = HeadMotion.heading(hist.at(1_050_000_000L));
        check(near(mid - h0, 0.25, 1e-3), "halfway between readings (got " + (mid - h0) + ")");
        check(near(HeadMotion.heading(hist.at(5_000_000_000L)), h1, 1e-4), "after the newest: the newest");
        check(near(HeadMotion.heading(hist.at(0)), h0, 1e-4), "before the oldest: the oldest");
        hist.add(side, 1_050_000_000L);                                        // (out of order: ignored)
        check(hist.samples == 2, "out-of-order reading ignored");
        check(m.headFromRotationVector(new float[]{Float.NaN, 0, 0, 1}) == null, "a broken reading gives nothing");
    }

    static void wire() {
        StringBuilder s = new StringBuilder();
        Wire.num(s, 1.23456, 3);
        s.append('|');
        Wire.num(s, -0.00004, 4);
        s.append('|');
        Wire.num(s, -2.5, 1);
        s.append('|');
        Wire.num(s, Double.NaN, 2);
        s.append('|');
        Wire.num(s, 0.06, 2);
        check(s.toString().equals("1.235|0.0000|-2.5|0.00|0.06"), "numbers: " + s);
        check(Wire.quote("a\"b\\c\n").equals("\"a\\\"b\\\\c \""), "quoting: " + Wire.quote("a\"b\\c\n"));
        String msg = sample();
        Map<String, Object> m = MiniJson.object(msg);
        check(m != null && "m".equals(m.get("t")), "a look is valid JSON");
        check(m != null && ((List<?>) m.get("hands")).size() == 1 && ((List<?>) ((Map<?, ?>) ((List<?>) m.get("hands")).get(0)).get("lm")).size() == 42, "a look has its hand's 42 numbers");
        check(m != null && m.get("head") instanceof Map && m.get("imu") instanceof List, "a look has the head and the turn");
    }

    static String sample() {
        float[] lm = new float[42], wl = new float[63];
        for (int i = 0; i < 42; i++) lm[i] = 0.5f + 0.001f * i;
        for (int i = 0; i < 63; i++) wl[i] = 0.001f * (i % 9) - 0.004f;
        HeadsetFinder.Head head = new HeadsetFinder.Head();
        head.x = 0.5f; head.y = 0.45f; head.dx = 0f; head.dy = -1f; head.size = 0.12f; head.red = 100; head.dark = 300;
        return Wire.look(7, 61.25, 640, 480, Collections.singletonList(new Wire.Hand(lm, wl, "Left", 0.97f)), head,
                null, null, new float[]{0, 0.1f, 0, 0.995f}, new float[]{0, 0.11f, 0, 0.994f}, 45);
    }

    static void json() {
        Object v = MiniJson.parse("{\"a\":[1,2.5,-3e2,true,false,null,\"x\\\"\\u00e9\"],\"b\":{\"c\":{}}}");
        check(MiniJson.write(v).equals("{\"a\":[1,2.5,-300,true,false,null,\"x\\\"\u00e9\"],\"b\":{\"c\":{}}}"), "JSON both ways: " + MiniJson.write(v));
        for (String bad : new String[]{"{", "{\"a\":}", "[1,]", "{\"a\" 1}", "nope", "{\"a\":1} x"}) {
            check(MiniJson.object(bad) == null, "not JSON: " + bad);
        }
    }

    static void settings() {
        Settings s = new Settings(null);
        check(s.num("height", 0) == 1.75 && s.num("predict", 0) == 60 && "auto".equals(s.str("mirrored", "")), "defaults");
        check(s.json().contains("zombie-shooter-b0tn.onrender.com"), "the Zombie Shooter is in the games list");
        Map<String, Object> p = MiniJson.object("{\"height\":1.82,\"fov\":500,\"smooth\":\"lots\",\"mirrored\":true,\"junk\":1,\"camRes\":\"1280x720\"}");
        check(s.apply(p), "a change is a change");
        check(s.num("height", 0) == 1.82 && s.num("fov", 0) == 170 && s.num("smooth", 0) == 0.5, "kept within limits; junk ignored");
        check(s.bool("mirrored", false) && "1280x720".equals(s.str("camRes", "")), "true/false and sizes");
        check(!s.apply(MiniJson.object("{\"height\":1.82}")), "the same again is no change");
        Settings back = new Settings(s.json());
        check(back.json().equals(s.json()), "saved and loaded back the same");
        s.apply(MiniJson.object("{\"games\":[{\"name\":\"Monkey MR\",\"url\":\"https://example.com/\"},{\"name\":\"bad\",\"url\":\"javascript:alert(1)\"},7]}"));
        check(s.json().contains("Monkey MR") && !s.json().contains("javascript:"), "games: web addresses only");
        check(new Settings("{nonsense").num("height", 0) == 1.75, "a broken save starts from the defaults");
    }

    static void server() {
        // RFC 6455's own example
        check(LinkServer.acceptKeyForTest("dGhlIHNhbXBsZSBub25jZQ==").equals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="), "WebSocket handshake key");
    }
}
