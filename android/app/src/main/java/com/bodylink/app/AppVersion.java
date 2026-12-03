package com.bodylink.app;

import android.content.Context;

/** The app's version ("1.3"), for its screen and the pages' news. */
final class AppVersion {
    private AppVersion() {
    }

    static String name(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }
}
