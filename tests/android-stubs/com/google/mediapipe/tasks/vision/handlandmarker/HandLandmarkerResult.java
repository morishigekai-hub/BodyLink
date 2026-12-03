package com.google.mediapipe.tasks.vision.handlandmarker; import com.google.mediapipe.tasks.components.containers.*; import java.util.List;
 public abstract class HandLandmarkerResult { public abstract long timestampMs(); public abstract List<List<NormalizedLandmark>> landmarks(); public abstract List<List<Landmark>> worldLandmarks(); }
