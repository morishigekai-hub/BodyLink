package com.google.mediapipe.tasks.vision.poselandmarker; import com.google.mediapipe.tasks.components.containers.*; import java.util.List;
 public abstract class PoseLandmarkerResult { public abstract List<List<NormalizedLandmark>> landmarks(); public abstract List<List<Landmark>> worldLandmarks(); }
