package com.herohan.uvcapp; import android.hardware.usb.UsbDevice; import com.serenegiant.usb.*; import java.util.List;
 public class CameraHelper implements ICameraHelper { public void setStateCallback(StateCallback c) {} public void selectDevice(UsbDevice d) {} public void openCamera(Size s) {} public Size getPreviewSize() { return null; }
 public List<Size> getSupportedSizeList() { return null; } public void setPreviewSize(Size s) {} public void startPreview() {} public void addSurface(Object surface, boolean isRecordable) {} public void removeSurface(Object surface) {}
 public void setFrameCallback(IFrameCallback cb, int pixelFormat) {} public void release() {} }
