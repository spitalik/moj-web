package sk.healthcompanion.app;

import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * Budíky k časom užitia liekov (hlavne v noci): zvonia nahlas zvukom budíka cez celú obrazovku.
 * set() nahradí všetky budíky okrem tých, ktoré patria profilom v keep (zamknuté zašifrované profily).
 */
@CapacitorPlugin(name = "HcAlarm")
public class HcAlarmPlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        try {
            JSArray list = call.getArray("alarms", new JSArray());
            JSArray keepArr = call.getArray("keep", new JSArray());
            JSArray doneArr = call.getArray("done", new JSArray());
            Set<String> keep = new HashSet<>();
            for (int i = 0; i < keepArr.length(); i++) keep.add(keepArr.getString(i));
            JSONArray old = AlarmStore.alarms(getContext()), out = new JSONArray();
            for (int i = 0; i < old.length(); i++) {
                JSONObject a = old.optJSONObject(i);
                if (a == null) continue;
                if (keep.contains(a.optString("pid"))) { out.put(a); continue; }
                AlarmStore.cancel(getContext(), a.optInt("id"));
            }
            long now = System.currentTimeMillis();
            for (int i = 0; i < list.length(); i++) {
                JSONObject a = list.getJSONObject(i);
                if (a.optLong("at") <= now) continue;
                AlarmStore.schedule(getContext(), a);
                out.put(a);
            }
            AlarmStore.saveAlarms(getContext(), out);
            // Zvoniaci budík dávky, ktorá je už v appke označená, stíchne.
            int ringing = AlarmService.currentId;
            if (ringing != 0) {
                for (int i = 0; i < doneArr.length(); i++) {
                    if (doneArr.getInt(i) == ringing) { AlarmService.stop(getContext()); break; }
                }
            }
            call.resolve(status());
        } catch (Exception e) {
            call.reject("alarm set failed", e);
        }
    }

    /** Akcie z budíka (Užité), ktoré sa ešte nezapísali do appky. */
    @PluginMethod
    public void takeActions(PluginCall call) {
        JSObject r = new JSObject();
        try { r.put("actions", new JSArray(AlarmStore.takeActions(getContext()).toString())); }
        catch (Exception e) { r.put("actions", new JSArray()); }
        call.resolve(r);
    }

    private JSObject status() {
        JSObject r = new JSObject();
        r.put("exact", AlarmStore.canExact(getContext()));
        boolean full = true;
        if (Build.VERSION.SDK_INT >= 34) {
            NotificationManager nm = getContext().getSystemService(NotificationManager.class);
            full = nm.canUseFullScreenIntent();
        }
        r.put("fullScreen", full);
        return r;
    }

    @PluginMethod
    public void status(PluginCall call) { call.resolve(status()); }

    /** Otvorí systémové nastavenie povolenia: what = 'exact' (presné budíky) alebo 'fullScreen'. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String what = call.getString("what", "exact");
        Uri pkg = Uri.parse("package:" + getContext().getPackageName());
        Intent i;
        if ("fullScreen".equals(what) && Build.VERSION.SDK_INT >= 34) i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg);
        else if ("exact".equals(what) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg);
        else i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { getActivity().startActivity(i); call.resolve(); }
        catch (Exception e) {
            try { getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); call.resolve(); }
            catch (Exception e2) { call.reject("settings failed", e2); }
        }
    }
}
