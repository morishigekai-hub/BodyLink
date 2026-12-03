package com.bodylink.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;

import com.bodylink.app.core.HeadMotion;
import com.bodylink.app.core.HeadsetFinder;
import com.bodylink.app.core.Hub;
import com.bodylink.app.core.Wire;
import com.google.mediapipe.framework.image.BitmapImageBuilder;
import com.google.mediapipe.framework.image.MPImage;
import com.google.mediapipe.tasks.components.containers.Category;
import com.google.mediapipe.tasks.components.containers.Landmark;
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark;
import com.google.mediapipe.tasks.core.BaseOptions;
import com.google.mediapipe.tasks.core.Delegate;
import com.google.mediapipe.tasks.vision.core.RunningMode;
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker;
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarkerResult;
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker;
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarkerResult;

import java.io.ByteArrayOutputStream;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Each webcam picture, looked at: your red headset (HeadsetFinder, every picture), your hands (Google's MediaPipe hand
 * tracker, every picture, on the phone's graphics chip), your body (MediaPipe's body tracker, every third picture, if
 * it's on), and how your head was turned when the picture was taken (the motion sensor's history). Each look goes to
 * every linked page as one message (core/Wire). When the trackers are busy, a new picture isn't queued: it's dropped
 * (the newest one is what matters). (Grown from the Zombie Shooter app's Trackers.)
 */
final class Trackers {
    private static final String TAG = "BodyLink";
    private final Context ctx;
    private final HeadMotion motion;
    private final Hub hub;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicInteger inFlight = new AtomicInteger();
    private volatile HandLandmarker hands;
    private volatile PoseLandmarker pose;
    private volatile boolean bodyOn = true, gpu;
    volatile double latencyMs = 45;
    private final HeadsetFinder finder = new HeadsetFinder();
    private byte[] small = new byte[0];
    private final byte[][] bytes = new byte[3][];
    private final Bitmap[] bitmaps = new Bitmap[3];
    private int poolNext, frameNo, gpuErrors;
    private long lastTs, takenAt, picAt, seq;
    private volatile float[] poseLm, poseWl;
    private volatile boolean poseNew;
    // what each picture was, by the trackers' time stamp (their answers come back later, on their own thread)
    private static final class Info {
        long ts, arrivalNs;
        int w, h;
        HeadsetFinder.Head head;
    }
    private final Info[] infos = new Info[16];
    private Method handednessMethod;
    private boolean handednessLooked;
    // counted, and shown once a second
    volatile String how = "starting the trackers";
    volatile int looks, handsSeen, headsSeen, perSecLooks, perSecHands, perSecHeads, dropped;
    volatile String problem = "";

    Trackers(Context c, HeadMotion motion, Hub hub) {
        ctx = c.getApplicationContext();
        this.motion = motion;
        this.hub = hub;
        for (int i = 0; i < infos.length; i++) infos[i] = new Info();
        worker.execute(() -> load(true));
    }

    void setBody(boolean on) {
        bodyOn = on;
    }

    // The graphics chip first (quick); if it can't, the processor.
    private void load(boolean tryGpu) {
        closeTrackers();
        if (tryGpu) {
            try {
                make(Delegate.GPU);
                gpu = true;
                how = "hands + body (graphics chip)";
                return;
            } catch (Throwable e) {
                Log.w(TAG, "trackers on the GPU", e);
                closeTrackers();
            }
        }
        try {
            make(Delegate.CPU);
            gpu = false;
            how = "hands + body (processor)";
        } catch (Throwable e2) {
            Log.w(TAG, "trackers", e2);
            how = "the trackers didn't start: " + e2.getMessage();
        }
    }

    private void make(Delegate d) {
        hands = HandLandmarker.createFromOptions(ctx, HandLandmarker.HandLandmarkerOptions.builder()
                .setBaseOptions(BaseOptions.builder().setModelAssetPath("hand_landmarker.task").setDelegate(d).build())
                .setRunningMode(RunningMode.LIVE_STREAM)
                .setNumHands(2)
                // (from above a hand is seen from its back, often holding something: a little more forgiving than the
                // defaults; anything that isn't really your hand is weeded out on the page)
                .setMinHandDetectionConfidence(0.45f)
                .setMinHandPresenceConfidence(0.4f)
                .setMinTrackingConfidence(0.4f)
                .setResultListener(this::onHands)
                .setErrorListener(e -> {
                    Log.w(TAG, "hands", e);
                    problem = "hand tracker: " + e.getMessage();
                    inFlight.set(0);
                    if (gpu && ++gpuErrors > 5) worker.execute(() -> load(false));   // (keeps failing on the graphics chip)
                })
                .build());
        pose = PoseLandmarker.createFromOptions(ctx, PoseLandmarker.PoseLandmarkerOptions.builder()
                .setBaseOptions(BaseOptions.builder().setModelAssetPath("pose_landmarker_lite.task").setDelegate(d).build())
                .setRunningMode(RunningMode.LIVE_STREAM)
                .setNumPoses(1)
                .setResultListener(this::onPose)
                .setErrorListener(e -> Log.w(TAG, "body", e))
                .build());
    }

    /** One picture from the webcam (RGBX, w × h), on the webcam's own thread: it only copies it. */
    void frame(ByteBuffer frame, int w, int h, long arrivalNs) {
        if (hands == null || frame == null) return;
        long now = SystemClock.uptimeMillis();
        if (inFlight.get() >= 2) {
            if (now - takenAt < 500) {
                dropped++;
                return;                                   // busy: drop this one
            }
            inFlight.set(0);                              // (a look that never came back: carry on)
        }
        int n = w * h * 4;
        if (frame.capacity() < n) return;
        int slot = poolNext;
        poolNext = (poolNext + 1) % bytes.length;
        if (bytes[slot] == null || bytes[slot].length != n) bytes[slot] = new byte[n];
        frame.rewind();
        frame.get(bytes[slot], 0, n);
        takenAt = now;
        inFlight.incrementAndGet();
        final byte[] b = bytes[slot];
        final int s = slot;
        worker.execute(() -> track(b, s, w, h, arrivalNs));
    }

    private void track(byte[] px, int slot, int w, int h, long arrivalNs) {
        HandLandmarker hl = hands;
        if (hl == null) {
            inFlight.decrementAndGet();
            return;
        }
        // the headset, on a small copy of the picture (160 across)
        int sw = 160, sh = Math.max(1, Math.round(160f * h / w));
        if (small.length != sw * sh * 3) small = new byte[sw * sh * 3];
        HeadsetFinder.shrink(px, w, h, small, sw, sh);
        HeadsetFinder.Head head = finder.find(small, sw, sh);
        // the picture for MediaPipe
        Bitmap b = bitmaps[slot];
        if (b == null || b.getWidth() != w || b.getHeight() != h) {
            b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            b.setHasAlpha(false);                         // (the fourth byte is padding, not see-through)
            bitmaps[slot] = b;
        }
        b.copyPixelsFromBuffer(ByteBuffer.wrap(px, 0, w * h * 4));
        long ts = Math.max(arrivalNs / 1_000_000L, lastTs + 1);   // (the trackers need each picture's time to be later)
        lastTs = ts;
        synchronized (infos) {
            Info in = infos[frameNo % infos.length];
            in.ts = ts;
            in.arrivalNs = arrivalNs;
            in.w = w;
            in.h = h;
            in.head = head;
        }
        int n = frameNo++;
        MPImage img = new BitmapImageBuilder(b).build();
        try {
            hl.detectAsync(img, ts);
        } catch (RuntimeException e) {
            inFlight.decrementAndGet();
            problem = "hand tracker: " + e.getMessage();
            Log.w(TAG, "hands", e);
        }
        PoseLandmarker pl = pose;
        if (bodyOn && pl != null && n % 3 == 0) {
            try {
                pl.detectAsync(img, ts);
            } catch (RuntimeException e) {
                Log.w(TAG, "body", e);
            }
        }
        if (hub.wantsPictures() && ts - picAt > 200) {    // a small picture, 5 a second, while a page shows it
            picAt = ts;
            sendPic(b);
        }
    }

    private Info infoFor(long ts) {
        synchronized (infos) {
            for (Info in : infos) if (in.ts == ts) {
                Info c = new Info();
                c.ts = in.ts;
                c.arrivalNs = in.arrivalNs;
                c.w = in.w;
                c.h = in.h;
                c.head = in.head;
                return c;
            }
        }
        return null;
    }

    private void onHands(HandLandmarkerResult r, MPImage input) {
        if (inFlight.decrementAndGet() < 0) inFlight.set(0);
        gpuErrors = 0;
        Info info = infoFor(r.timestampMs());
        if (info == null) return;
        long captureNs = info.arrivalNs - (long) (latencyMs * 1e6);
        float[] imu = motion.at(captureNs), imuNow = motion.latest();
        List<List<NormalizedLandmark>> lms = r.landmarks();
        List<List<Landmark>> wls = r.worldLandmarks();
        List<?> labels = handednessOf(r);
        List<Wire.Hand> found = new ArrayList<>();
        for (int i = 0; i < lms.size() && i < wls.size(); i++) {
            List<NormalizedLandmark> lm = lms.get(i);
            List<Landmark> wl = wls.get(i);
            if (lm.size() < 21 || wl.size() < 21) continue;
            float[] a = new float[42], w = new float[63];
            for (int k = 0; k < 21; k++) {
                a[k * 2] = lm.get(k).x();
                a[k * 2 + 1] = lm.get(k).y();
                w[k * 3] = wl.get(k).x();
                w[k * 3 + 1] = wl.get(k).y();
                w[k * 3 + 2] = wl.get(k).z();
            }
            String label = "";
            float score = 0;
            if (labels != null && i < labels.size() && labels.get(i) instanceof List && !((List<?>) labels.get(i)).isEmpty()) {
                Object c = ((List<?>) labels.get(i)).get(0);
                if (c instanceof Category) {
                    label = ((Category) c).categoryName();
                    score = ((Category) c).score();
                }
            }
            found.add(new Wire.Hand(a, w, label, score));
        }
        float[] pLm = null, pWl = null;
        if (poseNew) {
            poseNew = false;
            pLm = poseLm;
            pWl = poseWl;
        }
        double age = (SystemClock.elapsedRealtimeNanos() - captureNs) / 1e6;
        hub.look(Wire.look(seq++, age, info.w, info.h, found, info.head, pLm, pWl, imu, imuNow, latencyMs));
        looks++;
        handsSeen += found.size();
        if (info.head != null) headsSeen++;
    }

    // (MediaPipe's left / right: the method's name changed between versions, so it's found by name)
    private List<?> handednessOf(HandLandmarkerResult r) {
        if (!handednessLooked) {
            handednessLooked = true;
            for (String name : new String[]{"handedness", "handednesses"}) {
                try {
                    handednessMethod = r.getClass().getMethod(name);
                    break;
                } catch (NoSuchMethodException ignored) {
                }
            }
        }
        if (handednessMethod == null) return null;
        try {
            Object o = handednessMethod.invoke(r);
            return o instanceof List ? (List<?>) o : null;
        } catch (Exception e) {
            return null;
        }
    }

    private void onPose(PoseLandmarkerResult r, MPImage input) {
        if (r.landmarks().isEmpty() || r.worldLandmarks().isEmpty()) return;
        List<NormalizedLandmark> lm = r.landmarks().get(0);
        List<Landmark> wl = r.worldLandmarks().get(0);
        float[] a = new float[lm.size() * 3], b = new float[wl.size() * 3];
        for (int k = 0; k < lm.size(); k++) {
            a[k * 3] = lm.get(k).x();
            a[k * 3 + 1] = lm.get(k).y();
            a[k * 3 + 2] = lm.get(k).visibility().orElse(0f);
        }
        for (int k = 0; k < wl.size(); k++) {
            b[k * 3] = wl.get(k).x();
            b[k * 3 + 1] = wl.get(k).y();
            b[k * 3 + 2] = wl.get(k).z();
        }
        poseLm = a;
        poseWl = b;
        poseNew = true;
    }

    private void sendPic(Bitmap b) {
        try {
            int sw = 320, sh = Math.max(1, 320 * b.getHeight() / b.getWidth());
            Bitmap s = Bitmap.createScaledBitmap(b, sw, sh, true);
            ByteArrayOutputStream out = new ByteArrayOutputStream(24000);
            s.compress(Bitmap.CompressFormat.JPEG, 60, out);
            s.recycle();
            hub.picture(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP), sw, sh);
        } catch (RuntimeException e) {
            Log.w(TAG, "picture", e);
        }
    }

    /** Once a second: how many looks, hands and headsets in the last second. */
    void tick() {
        perSecLooks = looks;
        perSecHands = handsSeen;
        perSecHeads = headsSeen;
        looks = 0;
        handsSeen = 0;
        headsSeen = 0;
    }

    private void closeTrackers() {
        HandLandmarker hl = hands;
        PoseLandmarker pl = pose;
        hands = null;
        pose = null;
        try {
            if (hl != null) hl.close();
        } catch (RuntimeException ignored) {
        }
        try {
            if (pl != null) pl.close();
        } catch (RuntimeException ignored) {
        }
    }

    void close() {
        worker.execute(this::closeTrackers);
        worker.shutdown();
    }
}
