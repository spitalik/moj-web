package sk.universaltracker.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.fragment.app.FragmentActivity;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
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
import com.getcapacitor.JSArray;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import java.util.List;
import java.util.concurrent.Executor;

/**
 * Most medzi appkou (JavaScript) a službou TrackService.
 *   TrackRecorder.start({ title, text, fresh, interval }) – spustí nahrávanie trasy na pozadí (texty upozornenia v jazyku appky);
 *                                fresh = nová trasa (zmaže predchádzajúce body), interval = ms medzi meraniami GPS (2000–10000).
 *                                Bez povolenia polohy skončí chybou "perm".
 *   TrackRecorder.stop({ clear }) – zastaví službu; clear = zmaže body (appka si ich predtým vyzdvihne cez drain)
 *   TrackRecorder.status()       – { running, count, startedAt, error }
 *   TrackRecorder.drain({ from }) – merania od indexu from: { total, pts: [[lat, lon, ms, acc, alt|null]] }
 *   TrackRecorder.power()        – { ignoring, vendor }: či je appka vyňatá zo šetrenia batérie
 *   TrackRecorder.askBattery()   – systémové okno „Povoliť beh na pozadí“
 *   TrackRecorder.vendorSettings() – nastavenia batérie výrobcu (Xiaomi, Huawei, Oppo, Vivo, Samsung…), inak info o appke
 *   TrackRecorder.openGeo({ lat, lon }) – otvorí bod v mapovej aplikácii (geo:); bez nej chyba "no-app"
 *   TrackRecorder.openGpx({ name, data }) – odovzdá trasu ako súbor GPX mapovej aplikácii (Mapy.cz, OsmAnd, Locus…);
 *                                súbor je v cache appky a číta ho len vybraná aplikácia. Bez vhodnej aplikácie chyba "no-app".
 *   TrackRecorder.setNear({ r, title, pts: [[lat, lon, názov]] }) – náleziská, pri ktorých služba počas nahrávania
 *                                upozorní (vibrácia + upozornenie), keď je poloha bližšie ako r metrov
 *   TrackRecorder.share({ text, image, name }) – odovzdá text (a fotku JPEG v base64) aplikácii, ktorú používateľ vyberie
 *   TrackRecorder.bioCheck()     – { available }: či telefón má nastavený odtlačok prsta (alebo inú biometriu)
 *   TrackRecorder.bioAuth({ title, subtitle, cancel }) – systémové overenie odtlačkom; chyba pri zrušení / neúspechu
 *   TrackRecorder.takeShared()   – { text }: text alebo odkaz geo: zdieľaný z inej appky (Zdieľať → Tracker), raz; inak {}.
 *                                { shortcut: "find" | "rec" }: skratka z ikony appky (podržanie ikony na ploche).
 *                                Keď príde nový počas behu appky, plugin pošle udalosť "shared".
 */
@CapacitorPlugin(
    name = "TrackRecorder",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class TrackRecorderPlugin extends Plugin {

    // ---------- Miesto zdieľané z inej appky ----------
    private static final String TAKEN = "sk.universaltracker.sharedTaken";
    private String sharedText = null;
    private String shortcut = null;
    static final String SHORTCUT_FIND = "sk.universaltracker.app.NEW_FIND";
    static final String SHORTCUT_REC = "sk.universaltracker.app.RECORD";
    static final String SHORTCUT_SOS = "sk.universaltracker.app.SOS";

    @Override
    public void load() {
        // spustenie appky zdieľaním (text), odkazom geo: alebo skratkou z ikony
        Intent in = getActivity().getIntent();
        String s = sharedFrom(in), sc = shortcutFrom(in);
        if (s != null) { sharedText = s; in.putExtra(TAKEN, true); }
        if (sc != null) { shortcut = sc; in.putExtra(TAKEN, true); }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String s = sharedFrom(intent), sc = shortcutFrom(intent);
        if (s == null && sc == null) return;
        intent.putExtra(TAKEN, true);
        if (s != null) sharedText = s;
        if (sc != null) shortcut = sc;
        notifyListeners("shared", new JSObject());
    }

    // Skratka z ikony appky (shortcuts.xml): nový nález, spustenie nahrávania alebo SOS.
    private static String shortcutFrom(Intent in) {
        if (in == null || in.getBooleanExtra(TAKEN, false)) return null;
        if (SHORTCUT_FIND.equals(in.getAction())) return "find";
        if (SHORTCUT_REC.equals(in.getAction())) return "rec";
        if (SHORTCUT_SOS.equals(in.getAction())) return "sos";
        return null;
    }

    // Text zo SEND (predmet + text) alebo adresa geo: z VIEW; najviac 4000 znakov.
    private static String sharedFrom(Intent in) {
        if (in == null || in.getBooleanExtra(TAKEN, false)) return null;
        String out = null;
        if (Intent.ACTION_SEND.equals(in.getAction())) {
            CharSequence txt = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
            String subj = in.getStringExtra(Intent.EXTRA_SUBJECT);
            StringBuilder b = new StringBuilder();
            if (subj != null && !subj.trim().isEmpty()) b.append(subj.trim()).append('\n');
            if (txt != null) b.append(txt);
            out = b.toString();
        } else if (Intent.ACTION_VIEW.equals(in.getAction()) && in.getData() != null && "geo".equalsIgnoreCase(in.getData().getScheme())) {
            out = in.getData().toString();
        }
        if (out == null || out.trim().isEmpty()) return null;
        return out.length() > 4000 ? out.substring(0, 4000) : out;
    }

    @PluginMethod
    public void takeShared(PluginCall call) {
        JSObject r = new JSObject();
        if (sharedText != null) { r.put("text", sharedText); sharedText = null; }
        if (shortcut != null) { r.put("shortcut", shortcut); shortcut = null; }
        call.resolve(r);
    }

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
            .putExtra("fresh", call.getBoolean("fresh", false))
            .putExtra("interval", (long) Math.max(2000, Math.min(10000, call.getInt("interval", 2000))));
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

    // Otvorí bod v mapovej aplikácii (geo:). Bez nej chyba "no-app" a appka otvorí OpenStreetMap v prehliadači.
    @PluginMethod
    public void openGeo(PluginCall call) {
        Double lat = call.getDouble("lat"), lon = call.getDouble("lon");
        if (lat == null || lon == null || lat.isNaN() || lon.isNaN() || Math.abs(lat) > 90 || Math.abs(lon) > 180) { call.reject("bad", "bad"); return; }
        // Double.toString píše vždy desatinnú bodku (nezávisle od jazyka telefónu)
        String p = Double.toString(lat) + "," + Double.toString(lon);
        try {
            Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + p + "?q=" + p));
            // Tracker sám vie prijať geo:, ale tu ho nesmie ponúknuť (otvoril by sám seba): len iné mapové appky.
            PackageManager pm = getContext().getPackageManager();
            String me = getContext().getPackageName();
            Set<String> others = new HashSet<>();
            List<ComponentName> mine = new ArrayList<>();
            for (ResolveInfo ri : pm.queryIntentActivities(view, 0)) {
                if (ri.activityInfo == null) continue;
                if (me.equals(ri.activityInfo.packageName)) mine.add(new ComponentName(ri.activityInfo.packageName, ri.activityInfo.name));
                else others.add(ri.activityInfo.packageName);
            }
            if (others.isEmpty()) { call.reject("no-app", "no-app"); return; }
            ResolveInfo def = pm.resolveActivity(view, PackageManager.MATCH_DEFAULT_ONLY);
            if (def != null && def.activityInfo != null && others.contains(def.activityInfo.packageName)) {
                view.setPackage(def.activityInfo.packageName);            // predvolená mapová appka
                getActivity().startActivity(view);
            } else if (others.size() == 1) {
                view.setPackage(others.iterator().next());
                getActivity().startActivity(view);
            } else {
                Intent chooser = Intent.createChooser(view, null);
                if (!mine.isEmpty() && Build.VERSION.SDK_INT >= 24) chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, mine.toArray(new ComponentName[0]));
                getActivity().startActivity(chooser);
            }
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("no-app", "no-app");
        } catch (Exception e) {
            call.reject("io", "io");
        }
    }

    @PluginMethod
    public void openGpx(PluginCall call) {
        String data = call.getString("data", "");
        String name = call.getString("name", "track").replaceAll("[^A-Za-z0-9_-]", "");
        if (name.isEmpty() || name.length() > 60) name = "track";
        if (data == null || data.isEmpty() || data.length() > 50 * 1024 * 1024) { call.reject("bad", "bad"); return; }
        try {
            File dir = new File(getContext().getCacheDir(), "gpx");
            if (dir.exists()) { File[] old = dir.listFiles(); if (old != null) for (File f : old) f.delete(); }
            else if (!dir.mkdirs()) { call.reject("io", "io"); return; }
            File file = new File(dir, name + ".gpx");
            try (FileOutputStream o = new FileOutputStream(file)) { o.write(data.getBytes(StandardCharsets.UTF_8)); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            PackageManager pm = getContext().getPackageManager();
            String[] types = { "application/gpx+xml", "application/octet-stream" };
            for (String type : types) {
                Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (pm.queryIntentActivities(view, 0).isEmpty()) continue;
                Intent chooser = Intent.createChooser(view, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(chooser);
                call.resolve();
                return;
            }
            call.reject("no-app", "no-app");
        } catch (ActivityNotFoundException e) {
            call.reject("no-app", "no-app");
        } catch (Exception e) {
            call.reject("io", "io");
        }
    }

    // ---------- Upozornenie pri známom nálezisku ----------
    @PluginMethod
    public void setNear(PluginCall call) {
        double r = Math.max(10, Math.min(1000, call.getDouble("r", 50.0)));
        String title = call.getString("title", "");
        JSArray arr = call.getArray("pts", new JSArray());
        List<TrackService.NearPoint> list = new ArrayList<>();
        for (int i = 0; i < arr.length() && list.size() < 20000; i++) {
            JSONArray q = arr.optJSONArray(i);
            if (q == null || q.length() < 2) continue;
            double la = q.optDouble(0, Double.NaN), lo = q.optDouble(1, Double.NaN);
            if (Double.isNaN(la) || Double.isNaN(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) continue;
            String name = q.optString(2, "");
            if (name.length() > 60) name = name.substring(0, 60);
            list.add(new TrackService.NearPoint(la, lo, name));
        }
        TrackService.setNear(getContext(), list, r, title == null ? "" : title.length() > 80 ? title.substring(0, 80) : title);
        call.resolve();
    }

    // ---------- Zdieľanie nálezu (text a voliteľne fotka) ----------
    @PluginMethod
    public void share(PluginCall call) {
        String text = call.getString("text", "");
        String image = call.getString("image", "");
        String name = call.getString("name", "find").replaceAll("[^A-Za-z0-9_-]", "");
        if (name.isEmpty() || name.length() > 40) name = "find";
        if (text == null || text.length() > 10000 || (image != null && image.length() > 30 * 1024 * 1024)) { call.reject("bad", "bad"); return; }
        try {
            Intent send = new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_TEXT, text);
            File dir = new File(getContext().getCacheDir(), "share");
            if (dir.exists()) { File[] old = dir.listFiles(); if (old != null) for (File f : old) f.delete(); }
            if (image != null && !image.isEmpty()) {
                byte[] bytes = Base64.decode(image, Base64.DEFAULT);
                // len obrázok JPEG / PNG / WebP (podľa prvých bajtov)
                String mime = bytes.length > 12 && (bytes[0] & 0xff) == 0xff && (bytes[1] & 0xff) == 0xd8 ? "image/jpeg"
                    : bytes.length > 8 && (bytes[0] & 0xff) == 0x89 && bytes[1] == 'P' ? "image/png"
                    : bytes.length > 12 && bytes[0] == 'R' && bytes[8] == 'W' ? "image/webp" : null;
                if (mime == null) { call.reject("bad", "bad"); return; }
                if (!dir.exists() && !dir.mkdirs()) { call.reject("io", "io"); return; }
                File file = new File(dir, name + (mime.equals("image/png") ? ".png" : mime.equals("image/webp") ? ".webp" : ".jpg"));
                try (FileOutputStream o = new FileOutputStream(file)) { o.write(bytes); }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                send.setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else send.setType("text/plain");
            Intent chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (IllegalArgumentException e) {
            call.reject("bad", "bad");
        } catch (Exception e) {
            call.reject("io", "io");
        }
    }

    // ---------- Odtlačok prsta pre zámok appky ----------
    private static final int BIO = BiometricManager.Authenticators.BIOMETRIC_WEAK;

    @PluginMethod
    public void bioCheck(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", BiometricManager.from(getContext()).canAuthenticate(BIO) == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(r);
    }

    @PluginMethod
    public void bioAuth(PluginCall call) {
        if (BiometricManager.from(getContext()).canAuthenticate(BIO) != BiometricManager.BIOMETRIC_SUCCESS) { call.reject("unavailable", "unavailable"); return; }
        final FragmentActivity act = getActivity();
        final String title = call.getString("title", "Unlock");
        final String subtitle = call.getString("subtitle", "");
        final String cancel = call.getString("cancel", "Cancel");
        act.runOnUiThread(() -> {
            Executor ex = ContextCompat.getMainExecutor(act);
            BiometricPrompt prompt = new BiometricPrompt(act, ex, new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) { call.resolve(); }
                @Override public void onAuthenticationError(int code, CharSequence msg) { call.reject("cancel", "cancel"); }
                // jednotlivý neúspešný pokus: dialóg ostáva otvorený, systém ho ukončí sám
            });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title).setSubtitle(subtitle).setNegativeButtonText(cancel).setAllowedAuthenticators(BIO).build();
            try { prompt.authenticate(info); } catch (Exception e) { call.reject("cancel", "cancel"); }
        });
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
