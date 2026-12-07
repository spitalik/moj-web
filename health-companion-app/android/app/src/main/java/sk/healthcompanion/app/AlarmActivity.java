package sk.healthcompanion.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.lang.ref.WeakReference;

/** Obrazovka zvoniaceho budíka (aj cez zamknutú obrazovku): čas, liek a tlačidlá Užité / Odložiť / Vypnúť. */
public class AlarmActivity extends Activity {
    private static WeakReference<AlarmActivity> shown = new WeakReference<>(null);
    private String json;

    /** Tlačidlo/klepnutie „Zobraziť“ z notifikácie: cez túto obrazovku (aktivita smie otvoriť appku). */
    static PendingIntent openPi(Context c, String json, int req) {
        Intent i = new Intent(c, AlarmActivity.class).putExtra("alarm", json).putExtra("doAction", AlarmReceiver.ACTION_OPEN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void closeAll() {
        AlarmActivity a = shown.get();
        if (a != null) a.runOnUiThread(a::finish);
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        shown = new WeakReference<>(this);
        json = getIntent().getStringExtra("alarm");
        if (json != null && getIntent().getStringExtra("doAction") != null) { act(getIntent().getStringExtra("doAction")); return; }
        // Priamo otvorená obrazovka môže predbehnúť štart služby, preto sa pri nej nečaká na AlarmService.current.
        if (json == null || (AlarmService.current == null && !getIntent().getBooleanExtra("direct", false))) { finish(); return; }
        build();
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private TextView text(String s, float sp, boolean bold, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(String label, int bg, int fg, View.OnClickListener l) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        btn.setTextColor(fg);
        GradientDrawable d = new GradientDrawable();
        d.setColor(bg);
        d.setCornerRadius(dp(18));
        btn.setBackground(d);
        btn.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(64));
        lp.topMargin = dp(12);
        btn.setLayoutParams(lp);
        return btn;
    }

    private void build() {
        JSONObject a;
        try { a = new JSONObject(json); } catch (Exception e) { finish(); return; }
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#0F2A3A"));
        root.setPadding(dp(28), dp(48), dp(28), dp(40));

        root.addView(text(a.optString("time", ""), 64, true, Color.WHITE));
        TextView title = text(a.optString("title", ""), 20, false, Color.parseColor("#B9D3E2"));
        title.setPadding(0, dp(4), 0, dp(24));
        root.addView(title);
        TextView body = text(a.optString("body", ""), 26, true, Color.WHITE);
        body.setPadding(0, 0, 0, dp(40));
        root.addView(body);

        boolean open = a.optBoolean("open");
        root.addView(button(a.optString("lTaken", "Taken"), Color.parseColor("#2E9E6A"), Color.WHITE,
                v -> act(open ? AlarmReceiver.ACTION_OPEN : AlarmReceiver.ACTION_TAKEN)));
        root.addView(button(a.optString("lSnooze", "Snooze"), Color.parseColor("#2B5670"), Color.WHITE,
                v -> act(AlarmReceiver.ACTION_SNOOZE)));
        root.addView(button(a.optString("lDismiss", "Stop"), Color.parseColor("#3A3F44"), Color.WHITE,
                v -> act(AlarmReceiver.ACTION_DISMISS)));
        setContentView(root);
    }

    private void act(String action) {
        AlarmReceiver.handle(getApplicationContext(), action, json);
        if (AlarmReceiver.ACTION_OPEN.equals(action)) {
            try {
                startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception ignored) {}
        }
        finish();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String act = intent.getStringExtra("doAction");
        String j = intent.getStringExtra("alarm");
        if (act != null && j != null) { json = j; act(act); }
    }

    @Override
    protected void onDestroy() {
        if (shown.get() == this) shown = new WeakReference<>(null);
        super.onDestroy();
    }
}
