package android.content; public class Intent { public static final String ACTION_VIEW = "v"; public static final int FLAG_ACTIVITY_NEW_TASK = 1;
 public Intent() {} public Intent(Intent o) {} public Intent(String a) {} public Intent(String a, android.net.Uri u) {} public Intent(Context c, Class<?> k) {}
 public Intent addFlags(int f) { return this; } public Intent setPackage(String p) { return this; } public Intent setAction(String a) { return this; } public String getAction() { return null; } }
