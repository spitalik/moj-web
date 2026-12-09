package sk.healthcompanion.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

/** Spustenie budíka (z AlarmManagera) a tlačidlá v notifikácii budíka (Užité / Odložiť / Vypnúť). */
public class AlarmReceiver extends BroadcastReceiver {
    static final String ACTION_TAKEN = "sk.healthcompanion.app.ALARM_TAKEN";
    static final String ACTION_SNOOZE = "sk.healthcompanion.app.ALARM_SNOOZE";
    static final String ACTION_DISMISS = "sk.healthcompanion.app.ALARM_DISMISS";
    /** Budík s "open": true (napr. návšteva lekára): prvé tlačidlo otvorí appku na danej položke (cez AlarmActivity). */
    static final String ACTION_OPEN = "sk.healthcompanion.app.ALARM_OPEN";

    @Override
    public void onReceive(Context c, Intent intent) {
        String act = intent.getAction();
        String json = intent.getStringExtra("alarm");
        if (json == null) return;
        if (AlarmStore.ACTION_FIRE.equals(act)) {
            try { AlarmStore.remove(c, new JSONObject(json).optInt("id")); } catch (Exception ignored) {}
            AlarmStore.pushEvent(c, "fired", json);
            Intent s = new Intent(c, AlarmService.class).putExtra("alarm", json);
            ContextCompat.startForegroundService(c, s);
            // Budík zo setAlarmClock smie otvoriť obrazovku aj z pozadia; notifikácia cez celú obrazovku je záloha.
            try {
                Intent a = new Intent(c, AlarmActivity.class).putExtra("alarm", json).putExtra("direct", true)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
                c.startActivity(a);
            } catch (Exception ignored) {}
            return;
        }
        handle(c, act, json);
    }

    /** Spoločné spracovanie tlačidiel (notifikácia aj obrazovka budíka). */
    static void handle(Context c, String act, String json) {
        AlarmService.stop(c);
        AlarmStore.pushEvent(c, ACTION_TAKEN.equals(act) ? "taken" : ACTION_OPEN.equals(act) ? "open"
                : ACTION_SNOOZE.equals(act) ? "snooze" : "dismiss", json);
        JSONObject a;
        try { a = new JSONObject(json); } catch (Exception e) { return; }
        if (ACTION_TAKEN.equals(act) || ACTION_OPEN.equals(act)) {
            try {
                JSONObject q = new JSONObject();
                q.put("action", ACTION_OPEN.equals(act) ? "open" : "taken");
                q.put("extra", a.optJSONObject("extra"));
                q.put("at", System.currentTimeMillis());
                AlarmStore.pushAction(c, q);
            } catch (Exception ignored) {}
        } else if (ACTION_SNOOZE.equals(act)) {
            try {
                int min = Math.max(1, a.optInt("snoozeMin", 10));
                a.put("at", System.currentTimeMillis() + min * 60000L);
                AlarmStore.put(c, a);
                AlarmStore.schedule(c, a);
            } catch (Exception ignored) {}
        }
    }
}
