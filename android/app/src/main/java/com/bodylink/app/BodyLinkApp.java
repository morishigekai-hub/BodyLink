package com.bodylink.app;

import android.app.Application;
import android.content.Context;

import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.Date;

/**
 * The app itself. Its one job here: if the app ever stops with an error, the error is written down, so the next time
 * it opens, its screen can show it (the phone's own log can't be seen from here: a screenshot of that screen tells
 * Claude what went wrong). (As the Zombie Shooter app does.)
 */
public class BodyLinkApp extends Application {
    private static final String CRASH_FILE = "last-crash.txt";

    @Override
    public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            try {
                StringWriter w = new StringWriter();
                e.printStackTrace(new PrintWriter(w));
                String text = new Date() + " (" + thread.getName() + ")\n" + w;
                try (FileOutputStream out = openFileOutput(CRASH_FILE, MODE_PRIVATE)) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                }
            } catch (Throwable ignored) {
            }
            if (before != null) before.uncaughtException(thread, e);
        });
    }

    /** What went wrong last time (or null): the app's screen shows it once. */
    static String lastCrash(Context c) {
        try (FileInputStream in = c.openFileInput(CRASH_FILE)) {
            byte[] all = new byte[Math.min(in.available(), 64 * 1024)];
            int n = in.read(all);
            return n > 0 ? new String(all, 0, n, StandardCharsets.UTF_8) : null;
        } catch (Exception e) {
            return null;
        }
    }

    static void forgetCrash(Context c) {
        c.deleteFile(CRASH_FILE);
    }
}
