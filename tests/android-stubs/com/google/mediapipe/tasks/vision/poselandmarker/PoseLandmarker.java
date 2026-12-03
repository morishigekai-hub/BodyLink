package com.google.mediapipe.tasks.vision.poselandmarker; import com.google.mediapipe.tasks.core.*; import com.google.mediapipe.framework.image.MPImage; import com.google.mediapipe.tasks.vision.core.RunningMode;
 public final class PoseLandmarker implements AutoCloseable { public static PoseLandmarker createFromOptions(android.content.Context c, PoseLandmarkerOptions o) { return null; }
 public void detectAsync(MPImage i, long ts) {} public void close() {}
 public abstract static class PoseLandmarkerOptions { public static Builder builder() { return null; }
  public abstract static class Builder { public abstract Builder setBaseOptions(BaseOptions b); public abstract Builder setRunningMode(RunningMode m); public abstract Builder setNumPoses(Integer n);
   public abstract Builder setResultListener(OutputHandler.ResultListener<PoseLandmarkerResult, MPImage> l); public abstract Builder setErrorListener(ErrorListener l); public abstract PoseLandmarkerOptions build(); } } }
