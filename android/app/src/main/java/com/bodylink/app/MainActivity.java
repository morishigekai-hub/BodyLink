package com.bodylink.app;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * What the app's icon opens. Android only lets an app ask for things while it's on screen, so this asks first: the
 * camera permission (Android wants it before an app may use a USB webcam), notifications (the tracker shows one while
 * it runs), and the USB webcam itself. Then it starts the tracker (TrackerService) and, the first time, opens the
 * viewer in Chrome. Afterwards it shows how the tracker is doing.
 */
public class MainActivity extends Activity {
    private static final String TAG = "BodyLink";
    private static final int ASK = 1;
    private static final String USB_ANSWER = "com.bodylink.app.USB_ANSWER";
    static final String VIEWER = "http://127.0.0.1:" + TrackerService.PORT + "/";
    private static boolean viewerOpened;
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextView title, status, help;
    private BroadcastReceiver usbAnswer;
    private boolean started;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // a webcam plugged in while the tracker runs: it picks it up by itself (nothing to open)
        if (TrackerService.running && UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(getIntent().getAction())) {
            finish();
            return;
        }
        buildScreen();
        // the app stopped with an error last time: show it (a screenshot of this tells Claude what went wrong)
        String crash = BodyLinkApp.lastCrash(this);
        if (crash != null) {
            BodyLinkApp.forgetCrash(this);
            String[] lines = crash.split("\n");
            StringBuilder shown = new StringBuilder();
            for (int i = 0; i < lines.length && i < 16; i++) shown.append(lines[i].trim()).append('\n');
            status.setText("Last time the app stopped with an error. Take a screenshot of this for Claude, then tap here to carry on.\n\n" + shown);
            status.setOnClickListener(v -> {
                status.setOnClickListener(null);
                askPermissions();
            });
            return;
        }
        askPermissions();
    }

    private void buildScreen() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xff101418);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(48, 64, 48, 48);
        scroll.addView(col);
        title = text("BodyLink", 30, 0xff5aa9ff);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);
        status = text("Starting…", 16, 0xffe8edf2);
        status.setTypeface(Typeface.MONOSPACE);
        status.setPadding(0, 32, 0, 32);
        col.addView(status);
        col.addView(button("Open the viewer", v -> openViewer()));
        col.addView(button("Stop BodyLink", v -> {
            stopService(new Intent(this, TrackerService.class));
            finishAndRemoveTask();
        }));
        help = text("While BodyLink runs, any game on this phone that has BodyLink in it gets your arms, hands and head: "
                + "open the game in Chrome as usual (the first time, Chrome asks to let the site reach apps on this "
                + "device: allow it). The viewer shows what the webcam sees, lets you calibrate, and has a headset view "
                + "to try it.\n\nThe webcam can only be used by one app at a time: close the Zombie Shooter app (or any "
                + "USB camera app) while BodyLink runs.\n\nTo stop: swipe this app away, or Stop above, or Stop on its "
                + "notification.", 14, 0xff8fa0b2);
        help.setPadding(0, 40, 0, 0);
        col.addView(help);
        setContentView(scroll);
    }

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        return t;
    }

    private Button button(String label, android.view.View.OnClickListener on) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(17);
        b.setOnClickListener(on);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = 16;
        b.setLayoutParams(lp);
        b.setGravity(Gravity.CENTER);
        return b;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    private void askPermissions() {
        List<String> need = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.CAMERA);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            need.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (need.isEmpty()) {
            askUsb();
        } else {
            status.setText("Allow the camera, so BodyLink can use your USB webcam.");
            requestPermissions(need.toArray(new String[0]), ASK);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == ASK) askUsb();              // (said no: it still starts; its status says why)
    }

    private void askUsb() {
        UsbManager usb = (UsbManager) getSystemService(Context.USB_SERVICE);
        UsbDevice cam = usb == null ? null : Webcam.findWebcam(usb);
        if (cam == null || usb.hasPermission(cam)) {
            go();
            return;
        }
        status.setText("Allow BodyLink to use the USB webcam.");
        usbAnswer = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                go();
            }
        };
        IntentFilter filter = new IntentFilter(USB_ANSWER);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(usbAnswer, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(usbAnswer, filter);
        // (the answer comes back on this intent; Android adds to it, so it must be changeable)
        Intent answer = new Intent(USB_ANSWER).setPackage(getPackageName());
        int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
        try {
            usb.requestPermission(cam, PendingIntent.getBroadcast(this, 0, answer, flags));
            main.postDelayed(this::go, 60000);         // no answer for a minute: start anyway
        } catch (RuntimeException e) {
            Log.w(TAG, "USB permission", e);
            go();
        }
    }

    private void go() {
        if (started) return;
        started = true;
        if (usbAnswer != null) {
            try {
                unregisterReceiver(usbAnswer);
            } catch (RuntimeException ignored) {
            }
            usbAnswer = null;
        }
        try {
            startForegroundService(new Intent(this, TrackerService.class));
        } catch (RuntimeException e) {
            Log.w(TAG, "tracker not started", e);
            status.setText("The tracker didn't start: " + e.getMessage());
        }
        // the first time: the viewer (once the link is up)
        if (!viewerOpened) {
            viewerOpened = true;
            main.postDelayed(this::openViewer, 1200);
        }
        main.post(showStatus);
    }

    /** The viewer, in Chrome (or whichever browser, if Chrome isn't there). */
    private void openViewer() {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(VIEWER)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(new Intent(i).setPackage("com.android.chrome"));
        } catch (ActivityNotFoundException e) {
            try {
                startActivity(i);
            } catch (ActivityNotFoundException e2) {
                status.setText("No browser found to open " + VIEWER);
            }
        }
    }

    private final Runnable showStatus = new Runnable() {
        @Override
        public void run() {
            if (isFinishing()) return;
            status.setText((TrackerService.running ? "" : "Not running. ") + TrackerService.line + "\n\nViewer: " + VIEWER
                    + "\nApp version " + AppVersion.name(MainActivity.this));
            main.postDelayed(this, 500);
        }
    };

    @Override
    protected void onResume() {
        super.onResume();
        if (started) {
            main.removeCallbacks(showStatus);
            main.post(showStatus);
        }
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (usbAnswer != null) {
            try {
                unregisterReceiver(usbAnswer);
            } catch (RuntimeException ignored) {
            }
        }
        super.onDestroy();
    }
}
