package com.google.mediapipe.tasks.vision.handlandmarker; import com.google.mediapipe.tasks.core.*; import com.google.mediapipe.framework.image.MPImage; import com.google.mediapipe.tasks.vision.core.RunningMode;
 public final class HandLandmarker implements AutoCloseable { public static HandLandmarker createFromOptions(android.content.Context c, HandLandmarkerOptions o) { return null; }
 public void detectAsync(MPImage i, long ts) {} public void close() {}
 public abstract static class HandLandmarkerOptions { public static Builder builder() { return null; }
  public abstract static class Builder { public abstract Builder setBaseOptions(BaseOptions b); public abstract Builder setRunningMode(RunningMode m); public abstract Builder setNumHands(Integer n);
   public abstract Builder setMinHandDetectionConfidence(Float f); public abstract Builder setMinHandPresenceConfidence(Float f); public abstract Builder setMinTrackingConfidence(Float f);
   public abstract Builder setResultListener(OutputHandler.ResultListener<HandLandmarkerResult, MPImage> l); public abstract Builder setErrorListener(ErrorListener l); public abstract HandLandmarkerOptions build(); } } }
