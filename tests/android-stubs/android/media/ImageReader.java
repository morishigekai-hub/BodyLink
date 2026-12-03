package android.media; public class ImageReader implements AutoCloseable { public static ImageReader newInstance(int w, int h, int f, int max) { return null; }
 public android.view.Surface getSurface() { return null; } public Image acquireLatestImage() { return null; } public void close() {}
 public interface OnImageAvailableListener { void onImageAvailable(ImageReader r); } public void setOnImageAvailableListener(OnImageAvailableListener l, android.os.Handler h) {} }
