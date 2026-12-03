import com.bodylink.app.core.*;

import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.geom.Ellipse2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.List;

/**
 * The pretend app for the browser tests: the real server and hub (LinkServer + Hub + Settings, exactly as the app runs
 * them), the real files (web/), and instead of a webcam a recorded pretend session (tests/browser/make-replay.mjs),
 * played at its own speed over and over. Small "webcam pictures" are drawn from it for the viewer's camera view.
 * usage: java FakeApp <port (0 = any)> <web folder> [replay file]   (prints "ready <port>")
 */
public class FakeApp {
    public static void main(String[] args) throws Exception {
        System.setProperty("java.awt.headless", "true");
        int port = Integer.parseInt(args[0]);
        Path web = Paths.get(args[1]);
        List<double[]> times = new ArrayList<>();
        List<String> msgs = new ArrayList<>();
        if (args.length > 2) {
            for (String line : Files.readAllLines(Paths.get(args[2]), StandardCharsets.UTF_8)) {
                int sp = line.indexOf(' ');
                if (sp < 0) continue;
                times.add(new double[]{Double.parseDouble(line.substring(0, sp))});
                msgs.add(line.substring(sp + 1));
            }
        }
        final String[] saved = {null};
        Hub hub = new Hub(new Settings(null), json -> saved[0] = json);
        LinkServer server = new LinkServer("127.0.0.1", port, path -> {
            Path p = web.resolve(path).normalize();
            if (!p.startsWith(web.normalize()) || !Files.isRegularFile(p)) return null;
            return Files.readAllBytes(p);
        }, hub);
        hub.attach(server);
        server.start();
        System.out.println("ready " + server.port());
        System.out.flush();
        long start = System.nanoTime();
        double span = times.isEmpty() ? 1 : times.get(times.size() - 1)[0] + 0.1;
        int i = 0, loops = 0;
        long nextStatus = 0, nextPic = 0;
        String lastMsg = null;
        while (true) {
            double now = (System.nanoTime() - start) / 1e9;
            if (!msgs.isEmpty()) {
                double at = times.get(i)[0] + loops * span;
                if (now >= at) {
                    lastMsg = msgs.get(i);
                    hub.look(lastMsg);
                    i++;
                    if (i >= msgs.size()) { i = 0; loops++; }
                    continue;
                }
            }
            long ms = System.currentTimeMillis();
            if (ms >= nextStatus) {
                nextStatus = ms + 1000;
                hub.status("{\"t\":\"status\",\"app\":\"pretend\",\"camera\":\"USB webcam 640×480 (pretend)\",\"tracker\":\"hands + body (graphics chip, pretend)\",\"fps\":30,\"linked\":" + hub.linked() + "}");
            }
            if (hub.wantsPictures() && ms >= nextPic && lastMsg != null) {
                nextPic = ms + 200;
                hub.picture(picture(lastMsg), 320, 240);
            }
            Thread.sleep(2);
        }
    }

    // A pretend webcam picture, drawn from what the look says (so the viewer's dots should sit on the drawn hands).
    @SuppressWarnings("unchecked")
    static String picture(String msg) throws Exception {
        int w = 320, h = 240;
        BufferedImage im = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = im.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setColor(new Color(150, 118, 86));
        g.fillRect(0, 0, w, h);
        g.setColor(new Color(130, 100, 72));
        for (int x = 0; x < w; x += 24) g.drawLine(x, 0, x, h);
        Map<String, Object> m = MiniJson.object(msg);
        if (m != null) {
            Object hd = m.get("head");
            if (hd instanceof Map) {
                Map<String, Object> H = (Map<String, Object>) hd;
                double x = num(H, "x") * w, y = num(H, "y") * h, dx = num(H, "dx"), dy = num(H, "dy");
                g.setColor(new Color(90, 130, 170));
                g.fill(new Ellipse2D.Double(x - 34, y - 34, 68, 68));
                g.setColor(new Color(28, 22, 20));
                g.fill(new Ellipse2D.Double(x - 15, y - 15, 30, 30));
                g.setColor(new Color(200, 40, 36));
                g.setStroke(new BasicStroke(9));
                double ax = x + dx * 15, ay = y + dy * 15;
                g.drawLine((int) (ax - dy * 13), (int) (ay + dx * 13), (int) (ax + dy * 13), (int) (ay - dx * 13));
            }
            Object hands = m.get("hands");
            if (hands instanceof List) {
                g.setColor(new Color(220, 170, 135));
                g.setStroke(new BasicStroke(5, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                for (Object o : (List<Object>) hands) {
                    List<Object> lm = (List<Object>) ((Map<String, Object>) o).get("lm");
                    int[][] bones = {{0, 5}, {5, 8}, {0, 9}, {9, 12}, {0, 13}, {13, 16}, {0, 17}, {17, 20}, {0, 2}, {2, 4}};
                    for (int[] b : bones) {
                        g.drawLine((int) (((Number) lm.get(b[0] * 2)).doubleValue() * w), (int) (((Number) lm.get(b[0] * 2 + 1)).doubleValue() * h),
                                (int) (((Number) lm.get(b[1] * 2)).doubleValue() * w), (int) (((Number) lm.get(b[1] * 2 + 1)).doubleValue() * h));
                    }
                }
            }
        }
        g.dispose();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(im, "jpg", out);
        return Base64.getEncoder().encodeToString(out.toByteArray());
    }

    static double num(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof Number ? ((Number) v).doubleValue() : 0;
    }
}
