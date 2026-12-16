package sk.universaltracker.app;

import android.Manifest;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;

/**
 * Most medzi appkou (JavaScript) a službou TrackService.
 *   TrackRecorder.start({ title, text, fresh }) – spustí nahrávanie trasy na pozadí (texty upozornenia v jazyku appky);
 *                                fresh = nová trasa (zmaže predchádzajúce body). Bez povolenia polohy skončí chybou "perm".
 *   TrackRecorder.stop({ clear }) – zastaví službu; clear = zmaže body (appka si ich predtým vyzdvihne cez drain)
 *   TrackRecorder.status()       – { running, count, startedAt, error }
 *   TrackRecorder.drain({ from }) – merania od indexu from: { total, pts: [[lat, lon, ms, acc, alt|null]] }
 *   TrackRecorder.power()        – { ignoring, vendor }: či je appka vyňatá zo šetrenia batérie
 *   TrackRecorder.askBattery()   – systémové okno „Povoliť beh na pozadí“
 *   TrackRecorder.vendorSettings() – nastavenia batérie výrobcu (Xiaomi, Huawei, Oppo, Vivo, Samsung…), inak info o appke
 */
@CapacitorPlugin(
    name = "TrackRecorder",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class TrackRecorderPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "afterLocation");
            return;
        }
        askNotificationsThenStart(call);
    }

    @PermissionCallback
    private void afterLocation(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) { call.reject("perm", "perm"); return; }
        askNotificationsThenStart(call);
    }

    private void askNotificationsThenStart(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED && !call.getBoolean("asked", false)) {
            call.getData().put("asked", true);
            requestPermissionForAlias("notifications", call, "afterNotifications");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void afterNotifications(PluginCall call) {
        // Bez upozornení sa nahráva tiež, len ikonka v lište nebude viditeľná.
        doStart(call);
    }

    private void doStart(PluginCall call) {
        Intent i = new Intent(getContext(), TrackService.class)
            .putExtra("title", call.getString("title", "Track"))
            .putExtra("text", call.getString("text", ""))
            .putExtra("fresh", call.getBoolean("fresh", false));
        try {
            ContextCompat.startForegroundService(getContext(), i);
        } catch (Exception e) {
            call.reject("start", "start");
            return;
        }
        status(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        TrackService.markStopped(getContext(), call.getBoolean("clear", false));
        getContext().stopService(new Intent(getContext(), TrackService.class));
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("running", TrackService.running);
        synchronized (TrackService.LOCK) { r.put("count", TrackService.points.size()); }
        r.put("startedAt", TrackService.startedAt);
        r.put("error", TrackService.error);
        call.resolve(r);
    }

    @PluginMethod
    public void drain(PluginCall call) {
        int from = Math.max(0, call.getInt("from", 0));
        JSONArray arr = new JSONArray();
        int total;
        synchronized (TrackService.LOCK) {
            total = TrackService.points.size();
            for (int i = from; i < total && i < from + 5000; i++) {
                double[] p = TrackService.points.get(i);
                JSONArray q = new JSONArray();
                try {
                    q.put(p[0]); q.put(p[1]); q.put((long) p[2]); q.put(Math.round(p[3]));
                    if (Double.isNaN(p[4])) q.put(org.json.JSONObject.NULL);
                    else q.put(Math.round(p[4]));
                } catch (Exception e) { continue; }
                arr.put(q);
            }
        }
        JSObject r = new JSObject();
        r.put("total", total);
        r.put("from", from);
        r.put("pts", arr);
        r.put("running", TrackService.running);
        r.put("error", TrackService.error);
        call.resolve(r);
    }

    // ---------- Šetrenie batérie (Xiaomi a iní výrobcovia uspávajú appky aj so službou na popredí) ----------
    @PluginMethod
    public void power(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ignoring", ignoringBattery());
        r.put("vendor", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase());
        call.resolve(r);
    }

    private boolean ignoringBattery() {
        PowerManager pm = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    @PluginMethod
    public void askBattery(PluginCall call) {
        if (ignoringBattery()) { power(call); return; }
        Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
        if (!canOpen(i)) i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        if (!canOpen(i)) { power(call); return; }
        startActivityForResult(call, i, "afterSettings");
    }

    @PluginMethod
    public void vendorSettings(PluginCall call) {
        String pkg = getContext().getPackageName();
        String label = getContext().getApplicationInfo().loadLabel(getContext().getPackageManager()).toString();
        Intent[] tries = {
            new Intent("miui.intent.action.HIDDEN_APPS_CONFIG_ACTIVITY").putExtra("package_name", pkg).putExtra("package_label", label),
            component("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity").putExtra("package_name", pkg).putExtra("package_label", label),
            component("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
            component("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
            component("com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"),
            component("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
            component("com.oplus.battery", "com.oplus.powermanager.fuelgaue.PowerUsageModelActivity"),
            component("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
            component("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"),
            component("com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"),
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg))
        };
        for (Intent i : tries) {
            if (!canOpen(i)) continue;
            try { startActivityForResult(call, i, "afterSettings"); return; } catch (Exception e) { /* ďalšia */ }
        }
        power(call);
    }

    @ActivityCallback
    private void afterSettings(PluginCall call, ActivityResult result) {
        if (call != null) power(call);
    }

    private static Intent component(String pkg, String cls) {
        return new Intent().setComponent(new ComponentName(pkg, cls));
    }

    private boolean canOpen(Intent i) {
        PackageManager pm = getContext().getPackageManager();
        return i.resolveActivity(pm) != null;
    }
}
