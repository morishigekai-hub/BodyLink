package android.content; public abstract class Context { public static final String USB_SERVICE = "usb"; public static final int MODE_PRIVATE = 0; public static final int RECEIVER_NOT_EXPORTED = 4;
 public abstract Context getApplicationContext(); public abstract Object getSystemService(String n); public abstract <T> T getSystemService(Class<T> c);
 public abstract SharedPreferences getSharedPreferences(String n, int m); public abstract android.content.res.AssetManager getAssets(); public abstract int checkSelfPermission(String p);
 public abstract java.io.FileOutputStream openFileOutput(String n, int m) throws java.io.FileNotFoundException; public abstract java.io.FileInputStream openFileInput(String n) throws java.io.FileNotFoundException;
 public abstract boolean deleteFile(String n); public abstract String getPackageName(); public abstract android.content.pm.PackageManager getPackageManager();
 public abstract Intent registerReceiver(BroadcastReceiver r, IntentFilter f); public abstract Intent registerReceiver(BroadcastReceiver r, IntentFilter f, int flags); public abstract void unregisterReceiver(BroadcastReceiver r);
 public abstract ComponentName startForegroundService(Intent i); public abstract boolean stopService(Intent i); public abstract void startActivity(Intent i); }
