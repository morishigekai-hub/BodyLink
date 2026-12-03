package com.herohan.uvcapp; import android.hardware.usb.UsbDevice; import com.serenegiant.usb.*; import java.util.List;
 public interface ICameraHelper { interface StateCallback { void onAttach(UsbDevice d); void onDeviceOpen(UsbDevice d, boolean first); void onCameraOpen(UsbDevice d); void onCameraClose(UsbDevice d); void onDeviceClose(UsbDevice d); void onDetach(UsbDevice d); void onCancel(UsbDevice d); }
 void setStateCallback(StateCallback c); void selectDevice(UsbDevice d); void openCamera(Size s); Size getPreviewSize(); List<Size> getSupportedSizeList(); void setPreviewSize(Size s);
 void startPreview(); void addSurface(Object surface, boolean isRecordable); void removeSurface(Object surface); void setFrameCallback(IFrameCallback cb, int pixelFormat); void release(); }
