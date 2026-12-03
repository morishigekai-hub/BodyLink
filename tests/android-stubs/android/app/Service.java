package android.app; import android.content.Intent; public abstract class Service extends android.content.ContextWrapper {
 public static final int START_NOT_STICKY = 2; public void onCreate() {} public int onStartCommand(Intent i, int f, int id) { return 0; } public void onDestroy() {}
 public void onTaskRemoved(Intent i) {} public abstract android.os.IBinder onBind(Intent i); public final void stopSelf() {}
 public final void startForeground(int id, Notification n) {} public final void startForeground(int id, Notification n, int type) {} }
