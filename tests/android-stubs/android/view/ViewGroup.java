package android.view; public abstract class ViewGroup extends View { public ViewGroup(android.content.Context c) { super(c); } public void addView(View v) {}
 public static class LayoutParams { public static final int MATCH_PARENT = -1; public static final int WRAP_CONTENT = -2; public LayoutParams(int w, int h) {} }
 public static class MarginLayoutParams extends LayoutParams { public int topMargin; public MarginLayoutParams(int w, int h) { super(w, h); } } }
