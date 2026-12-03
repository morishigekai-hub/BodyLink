package android.content; public class ContextWrapper extends Context {
 public Context getApplicationContext() { return this; } public Object getSystemService(String n) { return null; } public <T> T getSystemService(Class<T> c) { return null; }
 public SharedPreferences getSharedPreferences(String n, int m) { return null; } public android.content.res.AssetManager getAssets() { return null; } public int checkSelfPermission(String p) { return 0; }
 public java.io.FileOutputStream openFileOutput(String n, int m) throws java.io.FileNotFoundException { return null; } public java.io.FileInputStream openFileInput(String n) throws java.io.FileNotFoundException { return null; }
 public boolean deleteFile(String n) { return true; } public String getPackageName() { return ""; } public android.content.pm.PackageManager getPackageManager() { return null; }
 public Intent registerReceiver(BroadcastReceiver r, IntentFilter f) { return null; } public Intent registerReceiver(BroadcastReceiver r, IntentFilter f, int flags) { return null; } public void unregisterReceiver(BroadcastReceiver r) {}
 public ComponentName startForegroundService(Intent i) { return null; } public boolean stopService(Intent i) { return true; } public void startActivity(Intent i) {}
 public android.app.Application getApplication() { return null; } }
