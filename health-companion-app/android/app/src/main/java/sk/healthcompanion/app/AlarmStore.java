package sk.healthcompanion.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Budíky k liekom: zoznam naplánovaných budíkov (aby sa dali zrušiť a obnoviť po reštarte)
 * a fronta akcií z budíka (Užité), ktoré si appka vyzdvihne pri ďalšom otvorení.
 * Budík (JSON): id, at (ms), pid, time, title, body, snoozeMin, lTaken, lSnooze, lDismiss, open (prvé tlačidlo otvorí appku), extra {kind, date, key, pid | kind visit, visitId}.
 */
final class AlarmStore {
    static final String PREFS = "hc_alarms";
    static final String ACTION_FIRE = "sk.healthcompanion.app.ALARM_FIRE";

    private AlarmStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized JSONArray alarms(Context c) {
        try { return new JSONArray(prefs(c).getString("list", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static synchronized void saveAlarms(Context c, JSONArray list) {
        prefs(c).edit().putString("list", list.toString()).apply();
    }

    static synchronized void remove(Context c, int id) {
        JSONArray list = alarms(c), out = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a != null && a.optInt("id") != id) out.put(a);
        }
        saveAlarms(c, out);
    }

    static synchronized void put(Context c, JSONObject alarm) {
        JSONArray list = alarms(c), out = new JSONArray();
        int id = alarm.optInt("id");
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a != null && a.optInt("id") != id) out.put(a);
        }
        out.put(alarm);
        saveAlarms(c, out);
    }

    static synchronized void pushAction(Context c, JSONObject action) {
        JSONArray q;
        try { q = new JSONArray(prefs(c).getString("actions", "[]")); } catch (Exception e) { q = new JSONArray(); }
        q.put(action);
        prefs(c).edit().putString("actions", q.toString()).apply();
    }

    /** Udalosť budíka pre záznam aktivity v appke: fired, taken, open, snooze, dismiss, missed. Najviac 500 čakajúcich. */
    static synchronized void pushEvent(Context c, String ev, String alarmJson) {
        try {
            JSONObject a = new JSONObject(alarmJson);
            JSONObject e = new JSONObject();
            e.put("ev", ev);
            e.put("at", System.currentTimeMillis());
            e.put("id", a.optInt("id"));
            e.put("extra", a.optJSONObject("extra"));
            JSONArray q;
            try { q = new JSONArray(prefs(c).getString("events", "[]")); } catch (Exception x) { q = new JSONArray(); }
            q.put(e);
            JSONArray out = new JSONArray();
            for (int i = Math.max(0, q.length() - 500); i < q.length(); i++) out.put(q.get(i));
            prefs(c).edit().putString("events", out.toString()).apply();
        } catch (Exception ignored) {}
    }

    static synchronized JSONArray takeEvents(Context c) {
        JSONArray q;
        try { q = new JSONArray(prefs(c).getString("events", "[]")); } catch (Exception e) { q = new JSONArray(); }
        prefs(c).edit().putString("events", "[]").apply();
        return q;
    }

    static synchronized JSONArray takeActions(Context c) {
        JSONArray q;
        try { q = new JSONArray(prefs(c).getString("actions", "[]")); } catch (Exception e) { q = new JSONArray(); }
        prefs(c).edit().putString("actions", "[]").apply();
        return q;
    }

    private static PendingIntent firePi(Context c, JSONObject alarm, int flags) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(ACTION_FIRE);
        if (alarm != null) i.putExtra("alarm", alarm.toString());
        return PendingIntent.getBroadcast(c, alarm == null ? 0 : alarm.optInt("id"), i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    static boolean canExact(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
    }

    /** Naplánuje budík v systéme. setAlarmClock zobudí zariadenie aj v úspornom režime. */
    static void schedule(Context c, JSONObject alarm) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long at = alarm.optLong("at");
        PendingIntent pi = firePi(c, alarm, PendingIntent.FLAG_UPDATE_CURRENT);
        if (canExact(c)) {
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent show = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), pi);
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    static void cancel(Context c, int id) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        Intent i = new Intent(c, AlarmReceiver.class).setAction(ACTION_FIRE);
        PendingIntent pi = PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (pi != null) { am.cancel(pi); pi.cancel(); }
    }

    /** Po reštarte alebo aktualizácii appky: znovu naplánuje budúce budíky, staré zahodí. */
    static synchronized void restoreAll(Context c) {
        JSONArray list = alarms(c), out = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a == null || a.optLong("at") <= now) continue;
            schedule(c, a);
            out.put(a);
        }
        saveAlarms(c, out);
    }
}
