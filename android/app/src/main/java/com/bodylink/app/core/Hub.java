package com.bodylink.app.core;

import java.util.Map;

/**
 * The app's side of the conversation with the pages (the viewer, your games), shared by the real app and the tests'
 * pretend app so both behave exactly alike:
 * <ul>
 *   <li>a page links: it gets the settings ({ t: "config" }) and the latest news ({ t: "status" }) at once;</li>
 *   <li>{ t: "hello", who }: remembered (the app's screen shows who's linked);</li>
 *   <li>{ t: "want", pic: true/false }: small webcam pictures for that page (the viewer's camera view);</li>
 *   <li>{ t: "set", settings: {...} }: kept (and saved), and every page gets the new settings.</li>
 * </ul>
 * The app hands it each look (look()), its news (status()) and small pictures (picture()).
 * Pure Java (no Android).
 */
public final class Hub implements LinkServer.Listener {
    /** Where the settings are saved (the app's preferences; nothing in the tests). */
    public interface Store {
        void save(String json);
    }

    /** Someone changed the settings (the app may need to reopen the webcam at another size, say). */
    public interface OnSettings {
        void changed(Settings s);
    }

    public final Settings settings;
    private final Store store;
    private volatile OnSettings onSettings;
    private volatile LinkServer server;
    private volatile String status = "{\"t\":\"status\"}";
    private volatile boolean wantPic;

    public Hub(Settings settings, Store store) {
        this.settings = settings;
        this.store = store;
    }

    public void attach(LinkServer s) {
        server = s;
    }

    public void onSettings(OnSettings o) {
        onSettings = o;
    }

    /** Whether any linked page wants small webcam pictures now. */
    public boolean wantsPictures() {
        return wantPic;
    }

    public int linked() {
        LinkServer s = server;
        return s == null ? 0 : s.clients().size();
    }

    /** Who's linked, for the app's screen ("the viewer, zombie-shooter-b0tn.onrender.com"). */
    public String whoIsLinked() {
        LinkServer s = server;
        if (s == null || s.clients().isEmpty()) return "nothing yet";
        StringBuilder b = new StringBuilder();
        for (LinkServer.Client c : s.clients()) {
            if (b.length() > 0) b.append(", ");
            b.append(c.who.isEmpty() ? "a page" : c.who);
        }
        return b.toString();
    }

    public String configMessage() {
        return "{\"t\":\"config\",\"settings\":" + settings.json() + "}";
    }

    // ---- from the app
    public void look(String json) {
        LinkServer s = server;
        if (s != null) s.broadcast(json, true);
    }

    public void status(String json) {
        status = json;
        LinkServer s = server;
        if (s != null) s.broadcast(json, false);
    }

    public void picture(String base64Jpeg, int w, int h) {
        LinkServer s = server;
        if (s == null) return;
        String msg = "{\"t\":\"pic\",\"w\":" + w + ",\"h\":" + h + ",\"jpg\":\"" + base64Jpeg + "\"}";
        for (LinkServer.Client c : s.clients()) if (c.wantsPic) c.send(msg, false);
    }

    // ---- from the pages
    @Override
    public void onOpen(LinkServer.Client c) {
        c.send(configMessage(), false);
        c.send(status, false);
    }

    @Override
    @SuppressWarnings("unchecked")
    public void onText(LinkServer.Client c, String text) {
        Map<String, Object> m = MiniJson.object(text);
        if (m == null) return;
        Object t = m.get("t");
        if ("hello".equals(t)) {
            Object who = m.get("who");
            if (who instanceof String) c.who = ((String) who).length() > 80 ? ((String) who).substring(0, 80) : (String) who;
        } else if ("want".equals(t)) {
            c.wantsPic = Boolean.TRUE.equals(m.get("pic"));
            recount();
        } else if ("set".equals(t)) {
            Object patch = m.get("settings");
            if (patch instanceof Map && settings.apply((Map<String, Object>) patch)) {
                if (store != null) store.save(settings.json());
                LinkServer s = server;
                if (s != null) s.broadcast(configMessage(), false);
                OnSettings o = onSettings;
                if (o != null) o.changed(settings);
            }
        }
    }

    @Override
    public void onClose(LinkServer.Client c) {
        c.wantsPic = false;
        recount();
    }

    private void recount() {
        LinkServer s = server;
        boolean any = false;
        if (s != null) for (LinkServer.Client c : s.clients()) if (c.isOpen() && c.wantsPic) any = true;
        wantPic = any;
    }
}
