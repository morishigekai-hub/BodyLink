package com.bodylink.app;

import android.content.Context;
import android.graphics.PixelFormat;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import com.herohan.uvcapp.CameraHelper;
import com.herohan.uvcapp.ICameraHelper;
import com.serenegiant.usb.Size;
import com.serenegiant.usb.UVCCamera;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/**
 * The USB webcam, read over USB directly (libusb + libuvc in the UVCAndroid library), the way USB camera apps do:
 * the Galaxy S23 doesn't offer USB cameras to other apps (Chrome can't see it).
 * <p>
 * Pictures arrive two ways at once, and whichever works is used: the library's frame callback (each picture as
 * bytes, as the Zombie Shooter app reads it), and a copy of its preview drawn into an off-screen picture (the way the
 * library's own examples always run: a preview surface added after the preview starts). If the frame callback stays
 * silent for a couple of seconds while the preview copy flows, the copy is used instead.
 */
final class Webcam {
    interface Sink {
        void frame(ByteBuffer rgbx, int w, int h, long arrivalNs);
    }

    private static final String TAG = "BodyLink";
    private final Context ctx;
    private final Sink sink;
    private final Handler main = new Handler(Looper.getMainLooper());
    private ICameraHelper camera;
    private volatile UsbDevice device;
    private int wantW = 640, wantH = 480;
    volatile int width, height;
    volatile String state = "no USB webcam plugged in";
    // the off-screen preview copy
    private ImageReader reader;
    private HandlerThread readerThread;
    private byte[] readerBytes;
    volatile long callbackFrames, readerFrames, openedAt;
    volatile boolean useReader;
    private long lastCallbackCount;

    Webcam(Context c, Sink sink) {
        this.ctx = c.getApplicationContext();
        this.sink = sink;
    }

    /** The first USB webcam plugged in (a device with a video part), or null. */
    static UsbDevice findWebcam(UsbManager usb) {
        for (UsbDevice d : usb.getDeviceList().values()) if (isWebcam(d)) return d;
        return null;
    }

    static boolean isWebcam(UsbDevice d) {
        if (d == null) return false;
        if (d.getDeviceClass() == UsbConstants.USB_CLASS_VIDEO) return true;
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            if (d.getInterface(i).getInterfaceClass() == UsbConstants.USB_CLASS_VIDEO) return true;
        }
        return false;
    }

    /** The picture size to ask the webcam for ("640x480"). Takes effect when it (re)opens. */
    void setSize(String wxh) {
        try {
            String[] p = wxh.split("x");
            wantW = Integer.parseInt(p[0]);
            wantH = Integer.parseInt(p[1]);
        } catch (RuntimeException e) {
            wantW = 640;
            wantH = 480;
        }
    }

    boolean sizeIs(String wxh) {
        return (wantW + "x" + wantH).equals(wxh);
    }

    void start() {
        try {
            camera = new CameraHelper();
            camera.setStateCallback(callback);
        } catch (RuntimeException e) {
            Log.w(TAG, "webcam", e);
            state = "couldn't start the webcam reader (" + e.getMessage() + ")";
            return;
        }
        main.postDelayed(lookAgain, 3000);
    }

    /** Close and open again (a new picture size). */
    void restart() {
        stop();
        device = null;
        start();
    }

    // (the library reports a webcam that's already plugged in by itself; if it hasn't after 3 seconds, look directly)
    private final Runnable lookAgain = this::lookAgainNow;

    private void lookAgainNow() {
        if (device != null || camera == null) return;
        UsbManager usb = (UsbManager) ctx.getSystemService(Context.USB_SERVICE);
        UsbDevice d = usb == null ? null : findWebcam(usb);
        if (d != null) callback.onAttach(d);
    }

    private final ICameraHelper.StateCallback callback = new ICameraHelper.StateCallback() {
        @Override
        public void onAttach(UsbDevice d) {
            if (device != null || !isWebcam(d) || camera == null) return;
            device = d;
            state = "opening the USB webcam";
            camera.selectDevice(d);                       // (asks for the USB permission if it's not given yet)
        }

        @Override
        public void onDeviceOpen(UsbDevice d, boolean isFirstOpen) {
            camera.openCamera(new Size(UVCCamera.UVC_VS_FRAME_MJPEG, wantW, wantH, 30, new ArrayList<>()));
        }

        @Override
        public void onCameraOpen(UsbDevice d) {
            Size s = camera.getPreviewSize();
            if (s == null || s.width != wantW || s.height != wantH) {   // the webcam didn't take that size: the nearest
                Size best = nearest(camera.getSupportedSizeList(), wantW, wantH);
                if (best != null) {
                    try {
                        camera.setPreviewSize(best);
                        s = best;
                    } catch (RuntimeException e) {
                        Log.w(TAG, "size", e);
                    }
                }
            }
            final int w = s != null ? s.width : wantW, h = s != null ? s.height : wantH;
            width = w;
            height = h;
            callbackFrames = 0;
            readerFrames = 0;
            lastCallbackCount = 0;
            useReader = false;
            openedAt = SystemClock.elapsedRealtime();
            camera.startPreview();
            // the preview copy (an off-screen picture), as the library's examples add a surface after the preview starts
            try {
                makeReader(w, h);
                camera.addSurface(reader.getSurface(), false);
            } catch (RuntimeException e) {
                Log.w(TAG, "preview copy", e);
            }
            // the pictures as bytes (RGBX: what MediaPipe takes)
            camera.setFrameCallback(frame -> {
                callbackFrames++;
                if (!useReader) sink.frame(frame, w, h, SystemClock.elapsedRealtimeNanos());
            }, UVCCamera.PIXEL_FORMAT_RGBX);
            state = "USB webcam " + w + "×" + h;
        }

        @Override
        public void onCameraClose(UsbDevice d) {
            state = "the USB webcam closed";
            dropReader();
        }

        @Override
        public void onDeviceClose(UsbDevice d) {
        }

        @Override
        public void onDetach(UsbDevice d) {
            if (d != null && d.equals(device)) {
                device = null;
                state = "the USB webcam was unplugged";
            }
        }

        @Override
        public void onCancel(UsbDevice d) {
            if (d != null && d.equals(device)) {
                device = null;
                state = "not allowed to use the USB webcam (open the app again to allow it)";
            }
        }
    };

    private void makeReader(int w, int h) {
        dropReader();
        readerThread = new HandlerThread("BodyLink-preview");
        readerThread.start();
        reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 3);
        readerBytes = new byte[w * h * 4];
        reader.setOnImageAvailableListener(r -> {
            Image im = null;
            try {
                im = r.acquireLatestImage();
                if (im == null) return;
                readerFrames++;
                if (!useReader) return;
                Image.Plane p = im.getPlanes()[0];
                ByteBuffer src = p.getBuffer();
                int rowStride = p.getRowStride(), iw = im.getWidth(), ih = im.getHeight();
                if (readerBytes.length != iw * ih * 4) readerBytes = new byte[iw * ih * 4];
                for (int y = 0; y < ih; y++) {
                    src.position(y * rowStride);
                    src.get(readerBytes, y * iw * 4, iw * 4);
                }
                sink.frame(ByteBuffer.wrap(readerBytes), iw, ih, SystemClock.elapsedRealtimeNanos());
            } catch (RuntimeException e) {
                Log.w(TAG, "preview copy frame", e);
            } finally {
                if (im != null) im.close();
            }
        }, new Handler(readerThread.getLooper()));
    }

    private void dropReader() {
        ImageReader r = reader;
        reader = null;
        if (r != null) {
            try {
                if (camera != null) camera.removeSurface(r.getSurface());
            } catch (RuntimeException ignored) {
            }
            try {
                r.close();
            } catch (RuntimeException ignored) {
            }
        }
        if (readerThread != null) {
            readerThread.quitSafely();
            readerThread = null;
        }
    }

    /** Once a second: switch to the preview copy if the frame callback has stayed silent. */
    String tick() {
        long since = openedAt == 0 ? 0 : SystemClock.elapsedRealtime() - openedAt;
        if (!useReader && since > 2500 && callbackFrames == lastCallbackCount && readerFrames > 0) {
            useReader = true;
            Log.w(TAG, "no frames from the frame callback: using the preview copy");
        }
        lastCallbackCount = callbackFrames;
        if (openedAt == 0) return "";
        return useReader ? "pictures from the preview copy" : callbackFrames > 0 ? "pictures from the webcam" : "waiting for pictures";
    }

    /** The picture size nearest the one wanted, as MJPEG if it can (quick to send over USB). */
    private static Size nearest(List<Size> sizes, int w, int h) {
        if (sizes == null) return null;
        Size best = null;
        long bestScore = Long.MAX_VALUE;
        for (Size s : sizes) {
            long score = Math.abs((long) s.width * s.height - (long) w * h);
            if (s.type != UVCCamera.UVC_VS_FRAME_MJPEG) score += 10_000_000L;
            if (score < bestScore) {
                bestScore = score;
                best = s;
            }
        }
        return best;
    }

    void stop() {
        main.removeCallbacks(lookAgain);
        dropReader();
        if (camera != null) {
            try {
                camera.release();
            } catch (RuntimeException ignored) {
            }
            camera = null;
        }
        openedAt = 0;
    }
}
