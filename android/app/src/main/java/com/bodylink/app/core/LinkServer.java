package com.bodylink.app.core;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * The app's local link: a tiny web server on the phone itself (127.0.0.1: nothing outside the phone can reach it).
 * It does two things on one port:
 * <ul>
 *   <li>serves the viewer page and the library files (plain HTTP GET), so a page opened at http://127.0.0.1:47800/
 *       needs nothing from the internet but the trackers' models;</li>
 *   <li>a WebSocket at /ws: every page on the phone that links to it (the viewer, any game) gets each look from the
 *       webcam as it happens, and can send settings back.</li>
 * </ul>
 * Pure Java (no Android), so it's tested on a computer (tests/java) with real browsers.
 * <p>
 * Each linked page has its own writer: the newest look replaces one that hasn't gone out yet (a slow page never
 * falls behind, it just skips), while other messages (settings, news, pictures) queue in order.
 */
public final class LinkServer {
    /** Where the files come from (the app's assets, or a folder in the tests). Returns null if there's no such file. */
    public interface Files {
        byte[] read(String path) throws IOException;
    }

    /** Who hears about the linked pages. Called on each page's own thread. */
    public interface Listener {
        void onOpen(Client c);

        void onText(Client c, String text);

        void onClose(Client c);
    }

    private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int MAX_HEAD = 16 * 1024, MAX_MESSAGE = 1 << 20, MAX_QUEUE = 64;

    private final String host;
    private final int port;
    private final Files files;
    private final Listener listener;
    private final CopyOnWriteArrayList<Client> clients = new CopyOnWriteArrayList<>();
    private volatile ServerSocket server;
    private volatile boolean running;
    private volatile String problem = "";
    public volatile int requests, opened;

    public LinkServer(String host, int port, Files files, Listener listener) {
        this.host = host;
        this.port = port;
        this.files = files;
        this.listener = listener;
    }

    public int port() {
        ServerSocket s = server;
        return s != null ? s.getLocalPort() : port;
    }

    public List<Client> clients() {
        return clients;
    }

    public String problem() {
        return problem;
    }

    public boolean running() {
        return running;
    }

    /** Starts listening (throws if the port is taken). */
    public void start() throws IOException {
        ServerSocket s = new ServerSocket();
        s.setReuseAddress(true);
        s.bind(new InetSocketAddress(InetAddress.getByName(host), port), 16);
        server = s;
        running = true;
        Thread t = new Thread(this::acceptLoop, "BodyLink-accept");
        t.setDaemon(true);
        t.start();
    }

    public void stop() {
        running = false;
        ServerSocket s = server;
        if (s != null) {
            try {
                s.close();
            } catch (IOException ignored) {
            }
        }
        for (Client c : clients) c.close();
        clients.clear();
    }

    /** Sends text to every linked page. latestOnly: a look (replaces one still waiting to go out). */
    public void broadcast(String text, boolean latestOnly) {
        for (Client c : clients) c.send(text, latestOnly);
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket s = server.accept();
                Thread t = new Thread(() -> handle(s), "BodyLink-page");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (running) problem = "accept: " + e.getMessage();
            }
        }
    }

    // One connection: a plain request for a file, or the WebSocket.
    private void handle(Socket s) {
        try {
            s.setTcpNoDelay(true);
            s.setSoTimeout(15000);                       // (a request must arrive in time; a linked page waits forever)
            InputStream in = s.getInputStream();
            OutputStream out = s.getOutputStream();
            String head = readHead(in);
            if (head == null) {
                s.close();
                return;
            }
            requests++;
            String[] lines = head.split("\r\n");
            String[] first = lines[0].split(" ");
            if (first.length < 2) {
                reply(out, 400, "text/plain", "bad request".getBytes(StandardCharsets.UTF_8), false);
                s.close();
                return;
            }
            String method = first[0].toUpperCase(Locale.ROOT), target = first[1];
            Map<String, String> h = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0) h.put(lines[i].substring(0, c).trim().toLowerCase(Locale.ROOT), lines[i].substring(c + 1).trim());
            }
            String path = target;
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);
            if (method.equals("GET") && "websocket".equalsIgnoreCase(h.get("upgrade")) && h.containsKey("sec-websocket-key")) {
                webSocket(s, in, out, h.get("sec-websocket-key"), h.getOrDefault("origin", ""));
                return;
            }
            if (method.equals("OPTIONS")) {
                reply(out, 204, null, new byte[0], false);
            } else if (method.equals("GET") || method.equals("HEAD")) {
                serveFile(out, path, method.equals("HEAD"));
            } else {
                reply(out, 405, "text/plain", "only GET".getBytes(StandardCharsets.UTF_8), false);
            }
            out.flush();
            s.close();
        } catch (IOException | RuntimeException e) {
            try {
                s.close();
            } catch (IOException ignored) {
            }
        }
    }

    private void serveFile(OutputStream out, String path, boolean headOnly) throws IOException {
        if (path.isEmpty() || path.equals("/")) path = "/index.html";
        if (path.contains("..") || path.contains("\\") || !path.startsWith("/")) {
            reply(out, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8), headOnly);
            return;
        }
        String rel = java.net.URLDecoder.decode(path.substring(1), "UTF-8");
        byte[] body = files == null ? null : files.read(rel);
        if (body == null) {
            reply(out, 404, "text/plain", ("not found: " + rel).getBytes(StandardCharsets.UTF_8), headOnly);
            return;
        }
        reply(out, 200, typeOf(rel), body, headOnly);
    }

    static String typeOf(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        if (n.endsWith(".html") || n.endsWith(".htm")) return "text/html; charset=utf-8";
        if (n.endsWith(".js") || n.endsWith(".mjs")) return "text/javascript; charset=utf-8";
        if (n.endsWith(".css")) return "text/css; charset=utf-8";
        if (n.endsWith(".json")) return "application/json; charset=utf-8";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".ico")) return "image/x-icon";
        if (n.endsWith(".wasm")) return "application/wasm";
        if (n.endsWith(".txt") || n.endsWith(".md")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    private static void reply(OutputStream out, int code, String type, byte[] body, boolean headOnly) throws IOException {
        String reason = code == 200 ? "OK" : code == 204 ? "No Content" : code == 404 ? "Not Found" : code == 405 ? "Method Not Allowed" : "Bad Request";
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        if (type != null) sb.append("Content-Type: ").append(type).append("\r\n");
        sb.append("Content-Length: ").append(body.length).append("\r\n");
        // any page on this phone may read these (a game on its own website imports the library from here, say)
        sb.append("Access-Control-Allow-Origin: *\r\n");
        sb.append("Access-Control-Allow-Methods: GET, OPTIONS\r\n");
        sb.append("Access-Control-Allow-Headers: *\r\n");
        sb.append("Access-Control-Allow-Private-Network: true\r\n");
        sb.append("Cache-Control: no-store\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (!headOnly && body.length > 0) out.write(body);
    }

    // The request's head, up to the empty line (null if the connection closed first, or it's too long).
    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(512);
        int state = 0;
        while (b.size() < MAX_HEAD) {
            int c = in.read();
            if (c < 0) return null;
            b.write(c);
            if (c == '\r' && (state == 0 || state == 2)) state++;
            else if (c == '\n' && (state == 1 || state == 3)) state++;
            else state = c == '\r' ? 1 : 0;
            if (state == 4) return b.toString("ISO-8859-1");
        }
        return null;
    }

    /** (for the tests) */
    public static String acceptKeyForTest(String key) {
        return acceptKey(key);
    }

    static String acceptKey(String key) {
        try {
            MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
            byte[] d = sha1.digest((key.trim() + GUID).getBytes(StandardCharsets.ISO_8859_1));
            return Base64.getEncoder().encodeToString(d);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private void webSocket(Socket s, InputStream in, OutputStream out, String key, String origin) throws IOException {
        String resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
                + acceptKey(key) + "\r\n\r\n";
        out.write(resp.getBytes(StandardCharsets.ISO_8859_1));
        out.flush();
        s.setSoTimeout(0);
        Client c = new Client(s, in, out, origin);
        clients.add(c);
        opened++;
        try {
            if (listener != null) listener.onOpen(c);
            c.startWriter();
            c.readLoop();
        } finally {
            c.close();
            clients.remove(c);
            if (listener != null) listener.onClose(c);
        }
    }

    /** One linked page. */
    public final class Client {
        private final Socket socket;
        private final InputStream in;
        private final OutputStream out;
        private final Object lock = new Object();
        private final ArrayDeque<String> queue = new ArrayDeque<>();
        private String latest;
        private volatile boolean open = true;
        public final String origin;
        /** What the page said it is ({ t: "hello", who }), for the app's news. */
        public volatile String who = "";
        /** Whether it wants small webcam pictures (the viewer's camera view). */
        public volatile boolean wantsPic;
        public volatile long sent, dropped, received;

        Client(Socket s, InputStream in, OutputStream out, String origin) {
            this.socket = s;
            this.in = in;
            this.out = out;
            this.origin = origin == null ? "" : origin;
        }

        public boolean isOpen() {
            return open;
        }

        /** Queue text to this page. latestOnly: replaces a look that hasn't gone out yet. */
        public void send(String text, boolean latestOnly) {
            synchronized (lock) {
                if (!open) return;
                if (latestOnly) {
                    if (latest != null) dropped++;
                    latest = text;
                } else {
                    if (queue.size() >= MAX_QUEUE) {
                        queue.pollFirst();
                        dropped++;
                    }
                    queue.addLast(text);
                }
                lock.notifyAll();
            }
        }

        void startWriter() {
            Thread t = new Thread(this::writeLoop, "BodyLink-writer");
            t.setDaemon(true);
            t.start();
        }

        private void writeLoop() {
            try {
                while (open) {
                    String next;
                    synchronized (lock) {
                        while (open && queue.isEmpty() && latest == null) lock.wait();
                        if (!open) return;
                        if (!queue.isEmpty()) next = queue.pollFirst();
                        else {
                            next = latest;
                            latest = null;
                        }
                    }
                    writeFrame(0x1, next.getBytes(StandardCharsets.UTF_8));
                    sent++;
                }
            } catch (InterruptedException | IOException e) {
                close();
            }
        }

        private void writeFrame(int opcode, byte[] payload) throws IOException {
            int n = payload.length;
            byte[] head;
            if (n < 126) head = new byte[]{(byte) (0x80 | opcode), (byte) n};
            else if (n < 65536) head = new byte[]{(byte) (0x80 | opcode), 126, (byte) (n >>> 8), (byte) n};
            else {
                head = new byte[10];
                head[0] = (byte) (0x80 | opcode);
                head[1] = 127;
                for (int i = 0; i < 8; i++) head[9 - i] = (byte) ((long) n >>> (8 * i));
            }
            byte[] frame = new byte[head.length + n];
            System.arraycopy(head, 0, frame, 0, head.length);
            System.arraycopy(payload, 0, frame, head.length, n);
            synchronized (out) {
                out.write(frame);
                out.flush();
            }
        }

        // Reads the page's frames until it closes: text (to the listener), ping (answered), close.
        void readLoop() throws IOException {
            ByteArrayOutputStream message = new ByteArrayOutputStream();
            boolean inText = false;
            while (open) {
                int b0 = in.read(), b1 = in.read();
                if (b0 < 0 || b1 < 0) return;
                boolean fin = (b0 & 0x80) != 0;
                int opcode = b0 & 0x0f;
                boolean masked = (b1 & 0x80) != 0;
                long len = b1 & 0x7f;
                if (len == 126) len = ((long) readByte() << 8) | readByte();
                else if (len == 127) {
                    len = 0;
                    for (int i = 0; i < 8; i++) len = (len << 8) | readByte();
                }
                if (len > MAX_MESSAGE || len < 0) return;
                byte[] mask = new byte[4];
                if (masked) readFully(mask);
                byte[] payload = new byte[(int) len];
                readFully(payload);
                if (masked) for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
                switch (opcode) {
                    case 0x1:                                   // text (maybe the first part of several)
                        message.reset();
                        message.write(payload);
                        inText = !fin;
                        if (fin) deliver(message);
                        break;
                    case 0x0:                                   // a later part
                        if (!inText) break;
                        if (message.size() + payload.length > MAX_MESSAGE) return;
                        message.write(payload);
                        if (fin) {
                            inText = false;
                            deliver(message);
                        }
                        break;
                    case 0x8:                                   // close: answer and stop
                        try {
                            writeFrame(0x8, payload.length >= 2 ? new byte[]{payload[0], payload[1]} : new byte[0]);
                        } catch (IOException ignored) {
                        }
                        return;
                    case 0x9:                                   // ping: pong
                        writeFrame(0xA, payload);
                        break;
                    default:                                    // pong, binary: nothing to do
                        break;
                }
            }
        }

        private void deliver(ByteArrayOutputStream message) {
            received++;
            String text = new String(message.toByteArray(), StandardCharsets.UTF_8);
            if (listener != null) {
                try {
                    listener.onText(this, text);
                } catch (RuntimeException e) {
                    problem = "listener: " + e;
                }
            }
        }

        private int readByte() throws IOException {
            int b = in.read();
            if (b < 0) throw new IOException("closed");
            return b;
        }

        private void readFully(byte[] b) throws IOException {
            int off = 0;
            while (off < b.length) {
                int n = in.read(b, off, b.length - off);
                if (n < 0) throw new IOException("closed");
                off += n;
            }
        }

        public void close() {
            synchronized (lock) {
                if (!open) return;
                open = false;
                lock.notifyAll();
            }
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }
}
