package com.bodylink.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import com.bodylink.app.core.HeadMotion;
import com.bodylink.app.core.Hub;
import com.bodylink.app.core.LinkServer;
import com.bodylink.app.core.Settings;
import com.bodylink.app.core.Wire;
import com.serenegiant.utils.UVCUtils;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

/**
 * BodyLink's engine, running while you play (your game is in front, in Chrome: so this is a "foreground service",
 * with a notification): the webcam (Webcam), the trackers (Trackers), the motion sensor (core/HeadMotion), and the
 * local link that serves it all to the pages on this phone (core/LinkServer + core/Hub, at http://127.0.0.1:47800).
 * It runs until the app is swiped away, or Stop is pressed on its notification or the app's screen.
 */
public class TrackerService extends Service implements SensorEventListener {
    private static final String TAG = "BodyLink";
    static final int PORT = 47800;
    private static final String CHANNEL = "tracker";
    private static final String STOP = "com.bodylink.app.STOP";
    static volatile boolean running;
    /** How it's going, in a line (the app's screen shows it). */
    static volatile String line = "starting…";

    private final Handler main = new Handler(Looper.getMainLooper());
    private Notification.Builder note;
    private String noteText = "";
    private Hub hub;
    private LinkServer server;
    private String serverProblem = "";
    private final HeadMotion motion = new HeadMotion();
    private SensorManager sensors;
    private HandlerThread sensorThread;
    private long motionCount, motionPerSec;
    private Webcam webcam;
    private Trackers trackers;
    private String camRes = "640x480";

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        inForeground();
        SharedPreferences prefs = getSharedPreferences("bodylink", MODE_PRIVATE);
        hub = new Hub(new Settings(prefs.getString("settings", null)), json -> prefs.edit().putString("settings", json).apply());
        hub.onSettings(s -> main.post(this::applySettings));
        startServer();
        startMotion();
        try {
            UVCUtils.init(getApplication());
        } catch (RuntimeException e) {
            Log.w(TAG, "UVCUtils", e);
        }
        trackers = new Trackers(this, motion, hub);
        webcam = new Webcam(this, (frame, w, h, t) -> trackers.frame(frame, w, h, t));
        camRes = hub.settings.str("camRes", "640x480");
        webcam.setSize(camRes);
        applySettings();
        webcam.start();
        main.postDelayed(status, 1000);
    }

    // The local link. (If the port is still held, by the last run closing down, say, it tries again shortly.)
    private void startServer() {
        if (server != null && server.running()) return;
        LinkServer s = new LinkServer("127.0.0.1", PORT, this::asset, hub);
        try {
            s.start();
            server = s;
            hub.attach(s);
            serverProblem = "";
        } catch (IOException e) {
            serverProblem = "the link couldn't start (" + e.getMessage() + "): trying again";
            Log.w(TAG, "server", e);
            main.postDelayed(this::startServer, 2000);
        }
    }

    // The viewer and the library, from the app itself (assets/web)
    private byte[] asset(String path) throws IOException {
        try (InputStream in = getAssets().open("web/" + path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(1024, in.available()));
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    // The phone's turn (its "game rotation vector": no compass), 100 times a second, on its own thread
    private void startMotion() {
        sensors = getSystemService(SensorManager.class);
        Sensor rv = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR);
        if (rv == null && sensors != null) rv = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rv == null) return;
        sensorThread = new HandlerThread("BodyLink-motion");
        sensorThread.start();
        sensors.registerListener(this, rv, 10_000, new Handler(sensorThread.getLooper()));
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        motion.add(e.values, e.timestamp);
        motionCount++;
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }

    // Settings from the pages (the viewer's Settings): the trackers and the webcam follow them
    private void applySettings() {
        Settings s = hub.settings;
        trackers.setBody(s.bool("body", true));
        trackers.latencyMs = s.num("camLatency", 45);
        String res = s.str("camRes", "640x480");
        if (!res.equals(camRes)) {
            camRes = res;
            webcam.setSize(res);
            webcam.restart();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && STOP.equals(intent.getAction())) stopSelf();
        return START_NOT_STICKY;
    }

    // Android 14+ wants to know why a service runs in the foreground: a connected device (the USB webcam), and the
    // camera (if allowed). Each is tried in turn: whichever Android accepts. (As the Zombie Shooter app does.)
    private void inForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Tracker", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, TrackerService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        note = new Notification.Builder(this, CHANNEL)
                .setContentTitle("BodyLink is tracking")
                .setContentText("Starting…")
                .setSmallIcon(android.R.drawable.ic_menu_camera)
                .setContentIntent(open)
                .addAction(new Notification.Action.Builder(null, "Stop", stop).build())
                .setOnlyAlertOnce(true)
                .setOngoing(true);
        Notification n = note.build();
        if (Build.VERSION.SDK_INT >= 30) {
            int both = ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE;
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                both |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
            }
            for (int type : new int[]{both, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE}) {
                try {
                    startForeground(1, n, type);
                    return;
                } catch (RuntimeException e) {
                    Log.w(TAG, "foreground " + type, e);
                }
            }
        }
        try {
            startForeground(1, n);
        } catch (RuntimeException e) {
            Log.w(TAG, "foreground", e);
        }
    }

    private void showInNotification(String text) {
        if (note == null || text.equals(noteText)) return;
        noteText = text;
        try {
            getSystemService(NotificationManager.class).notify(1, note.setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(text)).build());
        } catch (RuntimeException e) {
            Log.w(TAG, "notification", e);
        }
    }

    // How it's going, once a second: to every page ({ t: "status" }), the notification, and the app's screen
    private final Runnable status = new Runnable() {
        @Override
        public void run() {
            trackers.tick();
            String via = webcam.tick();
            motionPerSec = motionCount;
            motionCount = 0;
            String link = !serverProblem.isEmpty() ? serverProblem : hub.linked() + " page(s) linked";
            hub.status("{\"t\":\"status\",\"app\":" + Wire.quote(AppVersion.name(TrackerService.this))
                    + ",\"camera\":" + Wire.quote(webcam.state)
                    + ",\"tracker\":" + Wire.quote(trackers.how)
                    + ",\"fps\":" + trackers.perSecLooks
                    + ",\"hands\":" + trackers.perSecHands
                    + ",\"heads\":" + trackers.perSecHeads
                    + ",\"motion\":" + motionPerSec
                    + ",\"via\":" + Wire.quote(via)
                    + ",\"linked\":" + hub.linked()
                    + ",\"problem\":" + Wire.quote(trackers.problem) + "}");
            line = webcam.state + "\n" + trackers.how + "\n" + trackers.perSecLooks + " looks a second · hands "
                    + trackers.perSecHands + "/s · headset " + trackers.perSecHeads + "/s"
                    + (via.isEmpty() ? "" : "\n" + via)
                    + "\nmotion sensor " + motionPerSec + "/s\nlink: " + link + (hub.linked() > 0 ? " (" + hub.whoIsLinked() + ")" : "")
                    + (trackers.problem.isEmpty() ? "" : "\n" + trackers.problem);
            showInNotification(webcam.state + " · " + trackers.perSecLooks + " looks/s · " + link);
            if (server == null || !server.running()) startServer();
            main.postDelayed(this, 1000);
        }
    };

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();                                    // the app was swiped away: stop tracking
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        line = "stopped";
        main.removeCallbacksAndMessages(null);
        if (sensors != null) sensors.unregisterListener(this);
        if (sensorThread != null) sensorThread.quitSafely();
        if (webcam != null) webcam.stop();
        if (trackers != null) trackers.close();
        if (server != null) server.stop();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
