package android.view; public class View { public View(android.content.Context c) {} public interface OnClickListener { void onClick(View v); }
 public void setOnClickListener(OnClickListener l) {} public void setPadding(int a, int b, int c, int d) {} public void setBackgroundColor(int c) {} public void setLayoutParams(ViewGroup.LayoutParams p) {} }
