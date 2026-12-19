package sk.universaltracker.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Nahrávanie trasy na pozadí: služba na popredí typu „location“ so stálym upozornením v lište.
 * Polohu číta z GPS (LocationManager, bez Google Play služieb) každé 2 s a ukladá všetky merania
 * do pamäte a do súboru track-current.csv v priečinku appky. Ak systém proces ukončí, služba sa
 * znova spustí (START_STICKY) a body načíta zo súboru. Filtrovanie (presnosť, chvenie na mieste)
 * robí appka v JavaScripte (UT.trackAccept), aby pravidlá boli na jednom mieste.
 * Nič sa neodosiela mimo zariadenia.
 */
public class TrackService extends Service implements LocationListener {
    static final String CHANNEL = "track";
    static final int NOTIF_ID = 7;
    static final Object LOCK = new Object();
    /** Merania: { lat, lon, čas ms, presnosť m, výška m alebo NaN } */
    static final List<double[]> points = new ArrayList<>();
    static volatile boolean running = false;
    static volatile long startedAt = 0;
    static volatile String error = null;

    // ---------- Upozornenie pri známom nálezisku ----------
    static final String NEAR_CHANNEL = "near";
    static final class NearPoint {
        final double lat, lon; final String name; boolean announced;
        NearPoint(double lat, double lon, String name) { this.lat = lat; this.lon = lon; this.name = name; }
    }
    private static final Object NEAR_LOCK = new Object();
    private static List<NearPoint> near = new ArrayList<>();
    private static double nearR = 50;
    private static String nearTitle = "";
    private static int nearNotif = 100;

    static File nearFile(Context c) { return new File(c.getFilesDir(), "track-near.json"); }

    /** Zoznam sa uloží aj do súboru: po obnove služby systémom (bez appky) upozornenia fungujú ďalej. */
    static void setNear(Context c, List<NearPoint> list, double r, String title) {
        try {
            org.json.JSONArray a = new org.json.JSONArray();
            for (NearPoint p : list) a.put(new org.json.JSONArray().put(p.lat).put(p.lon).put(p.name));
            org.json.JSONObject o = new org.json.JSONObject().put("r", r).put("title", title).put("pts", a);
            try (FileWriter w = new FileWriter(nearFile(c), false)) { w.write(o.toString()); }
        } catch (Exception e) { /* len v pamäti */ }
        setNear(list, r, title);
    }

    private void loadNear() {
        synchronized (NEAR_LOCK) { if (!near.isEmpty()) return; }
        File f = nearFile(this);
        if (!f.exists()) return;
        try (BufferedReader r = new BufferedReader(new FileReader(f))) {
            StringBuilder sb = new StringBuilder(); String line;
            while ((line = r.readLine()) != null) sb.append(line);
            org.json.JSONObject o = new org.json.JSONObject(sb.toString());
            org.json.JSONArray a = o.optJSONArray("pts");
            List<NearPoint> list = new ArrayList<>();
            for (int i = 0; a != null && i < a.length() && i < 20000; i++) {
                org.json.JSONArray q = a.optJSONArray(i);
                if (q == null) continue;
                double la = q.optDouble(0, Double.NaN), lo = q.optDouble(1, Double.NaN);
                if (Double.isNaN(la) || Double.isNaN(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) continue;
                list.add(new NearPoint(la, lo, q.optString(2, "")));
            }
            setNear(list, Math.max(10, Math.min(1000, o.optDouble("r", 50))), o.optString("title", ""));
        } catch (Exception e) { /* bez upozornení */ }
    }

    static void setNear(List<NearPoint> list, double r, String title) {
        synchronized (NEAR_LOCK) {
            // už ohlásené náleziská ostanú ohlásené (zoznam sa posiela znova pri každej zmene nálezov)
            for (NearPoint p : list) for (NearPoint o : near) if (o.announced && o.lat == p.lat && o.lon == p.lon) { p.announced = true; break; }
            near = list; nearR = r; nearTitle = title;
        }
    }

    private void checkNear(Location l) {
        if (l.hasAccuracy() && l.getAccuracy() > 60) return;
        NearPoint hit = null; float best = Float.MAX_VALUE;
        float[] d = new float[1];
        synchronized (NEAR_LOCK) {
            for (NearPoint p : near) {
                Location.distanceBetween(l.getLatitude(), l.getLongitude(), p.lat, p.lon, d);
                if (d[0] <= nearR) { if (!p.announced) { p.announced = true; if (d[0] < best) { best = d[0]; hit = p; } } }
                else if (d[0] > 3 * nearR) p.announced = false;
            }
        }
        if (hit == null) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(NEAR_CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(NEAR_CHANNEL, nearTitle.isEmpty() ? "Near" : nearTitle, NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[] { 0, 300, 150, 300 });
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, NEAR_CHANNEL) : new Notification.Builder(this);
        b.setContentTitle(nearTitle).setContentText(hit.name + " · " + Math.round(best) + " m").setSmallIcon(android.R.drawable.ic_dialog_map)
            .setContentIntent(pi).setAutoCancel(true);
        if (Build.VERSION.SDK_INT < 26) b.setVibrate(new long[] { 0, 300, 150, 300 }).setPriority(Notification.PRIORITY_HIGH);
        try { nm.notify(nearNotif++ % 1000 + 100, b.build()); } catch (Exception e) { /* bez upozornenia */ }
    }

    private PowerManager.WakeLock wakeLock;
    private LocationManager lm;
    private FileWriter out;

    static File dataFile(Context c) { return new File(c.getFilesDir(), "track-current.csv"); }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences sp = getSharedPreferences("track", MODE_PRIVATE);
        String title, text;
        long interval;
        if (intent != null && intent.hasExtra("title")) {
            title = intent.getStringExtra("title");
            text = intent.getStringExtra("text");
            // interval merania polohy (2–10 s, nastavenie appky); dlhší šetrí batériu
            interval = Math.max(2000L, Math.min(10000L, intent.getLongExtra("interval", 2000L)));
            boolean fresh = intent.getBooleanExtra("fresh", false);
            if (fresh) {
                synchronized (LOCK) { points.clear(); }
                dataFile(this).delete();
                startedAt = System.currentTimeMillis();
            } else if (startedAt == 0) {
                startedAt = sp.getLong("startedAt", System.currentTimeMillis());
            }
            sp.edit().putString("title", title).putString("text", text).putLong("startedAt", startedAt).putLong("interval", interval).putBoolean("on", true).apply();
        } else {
            // Obnova po ukončení procesu systémom
            if (!sp.getBoolean("on", false)) { stopSelf(); return START_NOT_STICKY; }
            title = sp.getString("title", "Track");
            text = sp.getString("text", "");
            startedAt = sp.getLong("startedAt", System.currentTimeMillis());
            interval = sp.getLong("interval", 2000L);
        }
        if (points.isEmpty()) restoreFromFile();
        loadNear();

        startForegroundNow(title, text);
        if (!running) {
            running = true;
            error = null;
            try { out = new FileWriter(dataFile(this), true); } catch (IOException e) { out = null; }
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "UniversalTracker:track");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(12 * 60 * 60 * 1000L);
            }
            lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            try {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, interval, 0, this, Looper.getMainLooper());
            } catch (SecurityException e) {
                error = "perm";
                stopSelf();
            } catch (Exception e) {
                error = "gps";
                stopSelf();
            }
        }
        return START_STICKY;
    }

    private void startForegroundNow(String title, String text) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setContentTitle(title).setContentText(text).setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentIntent(pi).setOngoing(true).setOnlyAlertOnce(true).setWhen(startedAt).setUsesChronometer(true).setShowWhen(true);
        Notification n = b.build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        else startForeground(NOTIF_ID, n);
    }

    private void restoreFromFile() {
        File f = dataFile(this);
        if (!f.exists()) return;
        try (BufferedReader r = new BufferedReader(new FileReader(f))) {
            String line;
            synchronized (LOCK) {
                while ((line = r.readLine()) != null) {
                    String[] a = line.split(",");
                    if (a.length < 5) continue;
                    try {
                        points.add(new double[] { Double.parseDouble(a[0]), Double.parseDouble(a[1]), Double.parseDouble(a[2]), Double.parseDouble(a[3]), a[4].isEmpty() ? Double.NaN : Double.parseDouble(a[4]) });
                    } catch (NumberFormatException e) { /* poškodený riadok */ }
                }
            }
        } catch (IOException e) { /* bez obnovy */ }
    }

    @Override
    public void onLocationChanged(Location l) {
        double alt = l.hasAltitude() ? l.getAltitude() : Double.NaN;
        double acc = l.hasAccuracy() ? l.getAccuracy() : 999;
        double[] p = { l.getLatitude(), l.getLongitude(), (double) l.getTime(), acc, alt };
        synchronized (LOCK) { points.add(p); }
        checkNear(l);
        if (out != null) {
            try {
                out.write(p[0] + "," + p[1] + "," + (long) p[2] + "," + Math.round(acc) + "," + (Double.isNaN(alt) ? "" : String.valueOf(Math.round(alt))) + "\n");
                out.flush();
            } catch (IOException e) { /* záznam ostáva v pamäti */ }
        }
    }

    @Override public void onProviderEnabled(String provider) { error = null; }
    @Override public void onProviderDisabled(String provider) { error = "gps-off"; }
    @Override public void onStatusChanged(String provider, int status, Bundle extras) { }

    @Override
    public void onDestroy() {
        running = false;
        if (lm != null) try { lm.removeUpdates(this); } catch (Exception e) { /* nič */ }
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (out != null) try { out.close(); } catch (IOException e) { /* nič */ }
        super.onDestroy();
    }

    /** Ukončenie na žiadosť appky: služba sa už nemá obnovovať. */
    static void markStopped(Context c, boolean clear) {
        c.getSharedPreferences("track", MODE_PRIVATE).edit().putBoolean("on", false).apply();
        if (clear) {
            synchronized (LOCK) { points.clear(); }
            dataFile(c).delete();
            nearFile(c).delete();
            setNear(new ArrayList<>(), 50, "");
            startedAt = 0;
        }
    }
}
