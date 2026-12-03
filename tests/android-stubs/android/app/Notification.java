package android.app; public class Notification {
 public static class Builder { public Builder(android.content.Context c, String ch) {} public Builder setContentTitle(CharSequence s) { return this; } public Builder setContentText(CharSequence s) { return this; }
  public Builder setSmallIcon(int i) { return this; } public Builder setContentIntent(PendingIntent p) { return this; } public Builder addAction(Action a) { return this; }
  public Builder setOnlyAlertOnce(boolean b) { return this; } public Builder setOngoing(boolean b) { return this; } public Builder setStyle(Style s) { return this; } public Notification build() { return null; } }
 public static class Action { public static class Builder { public Builder(android.graphics.drawable.Icon i, CharSequence t, PendingIntent p) {} public Action build() { return null; } } }
 public abstract static class Style {} public static class BigTextStyle extends Style { public BigTextStyle bigText(CharSequence c) { return this; } } }
