package android.app; import android.content.*; import android.os.Bundle; public class Activity extends ContextWrapper {
 protected void onCreate(Bundle b) {} protected void onNewIntent(Intent i) {} protected void onResume() {} protected void onDestroy() {}
 public Intent getIntent() { return null; } public void setIntent(Intent i) {} public void finish() {} public void finishAndRemoveTask() {} public boolean isFinishing() { return false; }
 public void setContentView(android.view.View v) {} public void requestPermissions(String[] p, int code) {} public void onRequestPermissionsResult(int c, String[] p, int[] g) {}
 public void startActivity(Intent i) {} }
