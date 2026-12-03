package com.bodylink.app.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The settings every page shares (your height, the webcam's height and view, smoothness, your games...): kept by the
 * app, so changing one in the viewer changes it in every game. A page sends { t: "set", settings: { key: value } };
 * only the keys below are taken, each checked and kept within sensible limits (a page can't break the app with a
 * typo). Pure Java (no Android).
 */
public final class Settings {
    private final Map<String, Object> values = new LinkedHashMap<>();

    // name -> { kind, min, max, default }   kinds: n = number, b = true/false, m = "auto"/true/false, r = "WxH",
    // g = the games list
    private static final Object[][] KEYS = {
            {"height", "n", 1.0, 2.3, 1.75},          // your height (m)
            {"camHeight", "n", 1.2, 4.5, 2.6},        // the webcam's height above the floor (m)
            {"fov", "n", 30.0, 170.0, 70.0},          // how wide the webcam sees, side to side (degrees)
            {"mirrored", "m", null, null, "auto"},    // a mirrored picture: "auto" finds out
            {"handScale", "n", 0.6, 1.6, 1.0},        // (Calibrate)
            {"armScale", "n", 0.7, 1.4, 1.0},         // (Calibrate)
            {"headSizeRef", "n", 0.0, 1.0, 0.0},      // (Calibrate)
            {"smooth", "n", 0.0, 1.0, 0.5},           // 0 = quick, 1 = very smooth
            {"predict", "n", 0.0, 150.0, 60.0},       // ms carried ahead
            {"crouch", "b", null, null, false},       // follow crouching
            {"camLatency", "n", 0.0, 200.0, 45.0},    // ms from a picture being taken to the app getting it
            {"camRes", "r", null, null, "640x480"},   // the webcam's picture size
            {"body", "b", null, null, true},          // run the body tracker too (every third picture)
            {"games", "g", null, null, null},         // the viewer's list of games: [{ name, url }]
    };

    public Settings(String saved) {
        for (Object[] k : KEYS) if (k[4] != null) values.put((String) k[0], k[4]);
        values.put("games", defaultGames());
        Map<String, Object> m = MiniJson.object(saved);
        if (m != null) apply(m);
    }

    private static List<Object> defaultGames() {
        List<Object> g = new ArrayList<>();
        Map<String, Object> z = new LinkedHashMap<>();
        z.put("name", "Zombie Shooter");
        z.put("url", "https://zombie-shooter-b0tn.onrender.com/");
        g.add(z);
        return g;
    }

    /** Takes what it can from a patch; returns true if anything changed. */
    @SuppressWarnings("unchecked")
    public synchronized boolean apply(Map<String, Object> patch) {
        if (patch == null) return false;
        boolean changed = false;
        for (Object[] k : KEYS) {
            String name = (String) k[0];
            if (!patch.containsKey(name)) continue;
            Object v = patch.get(name), ok = null;
            switch ((String) k[1]) {
                case "n":
                    if (v instanceof Number && !Double.isNaN(((Number) v).doubleValue())) {
                        double d = Math.max((Double) k[2], Math.min((Double) k[3], ((Number) v).doubleValue()));
                        ok = d;
                    }
                    break;
                case "b":
                    if (v instanceof Boolean) ok = v;
                    break;
                case "m":
                    if (v instanceof Boolean || "auto".equals(v)) ok = v;
                    break;
                case "r":
                    if (v instanceof String && ((String) v).matches("\\d{3,4}x\\d{3,4}")) ok = v;
                    break;
                case "g":
                    if (v instanceof List) {
                        List<Object> games = new ArrayList<>();
                        for (Object o : (List<Object>) v) {
                            if (!(o instanceof Map)) continue;
                            Object nm = ((Map<String, Object>) o).get("name"), url = ((Map<String, Object>) o).get("url");
                            if (!(nm instanceof String) || !(url instanceof String)) continue;
                            String u = ((String) url).trim();
                            if (!u.startsWith("https://") && !u.startsWith("http://")) continue;
                            Map<String, Object> g = new LinkedHashMap<>();
                            g.put("name", ((String) nm).length() > 60 ? ((String) nm).substring(0, 60) : nm);
                            g.put("url", u);
                            games.add(g);
                            if (games.size() >= 30) break;
                        }
                        ok = games;
                    }
                    break;
                default:
                    break;
            }
            if (ok != null && !ok.equals(values.get(name))) {
                values.put(name, ok);
                changed = true;
            }
        }
        return changed;
    }

    public synchronized double num(String key, double fallback) {
        Object v = values.get(key);
        return v instanceof Number ? ((Number) v).doubleValue() : fallback;
    }

    public synchronized boolean bool(String key, boolean fallback) {
        Object v = values.get(key);
        return v instanceof Boolean ? (Boolean) v : fallback;
    }

    public synchronized String str(String key, String fallback) {
        Object v = values.get(key);
        return v instanceof String ? (String) v : fallback;
    }

    /** Everything, as JSON (to save, and to send to the pages). */
    public synchronized String json() {
        return MiniJson.write(values);
    }
}
