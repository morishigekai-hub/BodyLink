package android.hardware.usb; public class UsbManager { public static final String ACTION_USB_DEVICE_ATTACHED = "a";
 public java.util.HashMap<String, UsbDevice> getDeviceList() { return null; } public boolean hasPermission(UsbDevice d) { return false; } public void requestPermission(UsbDevice d, android.app.PendingIntent p) {} }
