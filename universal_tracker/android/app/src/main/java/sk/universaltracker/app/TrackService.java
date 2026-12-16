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
        if (intent != null && intent.hasExtra("title")) {
            title = intent.getStringExtra("title");
            text = intent.getStringExtra("text");
            boolean fresh = intent.getBooleanExtra("fresh", false);
            if (fresh) {
                synchronized (LOCK) { points.clear(); }
                dataFile(this).delete();
                startedAt = System.currentTimeMillis();
            } else if (startedAt == 0) {
                startedAt = sp.getLong("startedAt", System.currentTimeMillis());
            }
            sp.edit().putString("title", title).putString("text", text).putLong("startedAt", startedAt).putBoolean("on", true).apply();
        } else {
            // Obnova po ukončení procesu systémom
            if (!sp.getBoolean("on", false)) { stopSelf(); return START_NOT_STICKY; }
            title = sp.getString("title", "Track");
            text = sp.getString("text", "");
            startedAt = sp.getLong("startedAt", System.currentTimeMillis());
        }
        if (points.isEmpty()) restoreFromFile();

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
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000, 0, this, Looper.getMainLooper());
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
            startedAt = 0;
        }
    }
}
