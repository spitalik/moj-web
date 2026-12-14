package sk.healthcompanion.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONObject;

/**
 * Zvoniaci budík: hlasný zvuk budíka v slučke (zvuk budíkov, teda aj v tichom režime), vibrácie
 * a notifikácia cez celú obrazovku (AlarmActivity). Po RING_MS stíchne a nechá obyčajnú notifikáciu.
 */
public class AlarmService extends Service {
    static final String CHANNEL = "hc_med_alarm";
    static final String CHANNEL_MISSED = "hc_med_alarm_missed";
    static final int NOTIF_ID = 74001;
    static final long RING_MS = 5 * 60 * 1000L;
    static final String ACTION_STOP = "sk.healthcompanion.app.ALARM_STOP";

    static volatile String current = null;   // JSON zvoniaceho budíka
    static volatile int currentId = 0;

    private MediaPlayer player;
    private Vibrator vibrator;
    private PowerManager.WakeLock wake;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = this::ringTimeout;

    static void stop(Context c) {
        if (current == null) return;
        Intent i = new Intent(c, AlarmService.class).setAction(ACTION_STOP);
        try { c.startService(i); } catch (Exception e) { /* služba už nebeží */ }
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            finishRinging();
            return START_NOT_STICKY;
        }
        String json = intent.getStringExtra("alarm");
        JSONObject a;
        try { a = new JSONObject(json); } catch (Exception e) { stopSelf(); return START_NOT_STICKY; }
        silence();
        current = json;
        currentId = a.optInt("id");
        ensureChannels();
        Notification n = buildRinging(a, json);
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0;
        ServiceCompat.startForeground(this, NOTIF_ID, n, type);
        startSound();
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, RING_MS);
        return START_NOT_STICKY;
    }

    private PendingIntent actionPi(String action, String json, int code) {
        Intent i = new Intent(this, AlarmReceiver.class).setAction(action).putExtra("alarm", json);
        return PendingIntent.getBroadcast(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification buildRinging(JSONObject a, String json) {
        Intent full = new Intent(this, AlarmActivity.class).putExtra("alarm", json)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        PendingIntent fullPi = PendingIntent.getActivity(this, 2, full, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String title = a.optString("title", "Spitalik Medication & Visits Tracker");
        String body = a.optString("body", "");
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_alarm)
                .setContentTitle(title)
                .setContentText(body)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setOnlyAlertOnce(true)
                // Nie setSilent: tichá notifikácia nevyskočí a systém nespustí obrazovku budíka.
                // Zvuk aj vibrácie púšťa služba, kanál je bez zvuku.
                .setFullScreenIntent(fullPi, true)
                .setContentIntent(fullPi)
                .addAction(0, a.optString("lTaken", "Taken"), a.optBoolean("open")
                        ? AlarmActivity.openPi(this, json, 11) : actionPi(AlarmReceiver.ACTION_TAKEN, json, 11))
                .addAction(0, a.optString("lSnooze", "Snooze"), actionPi(AlarmReceiver.ACTION_SNOOZE, json, 12))
                .addAction(0, a.optString("lDismiss", "Stop"), actionPi(AlarmReceiver.ACTION_DISMISS, json, 13))
                .build();
    }

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Budík k liekom", NotificationManager.IMPORTANCE_HIGH);
            ch.setSound(null, null);          // zvuk púšťa služba (zvuk budíka v slučke)
            ch.enableVibration(false);        // vibruje služba
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CHANNEL_MISSED) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_MISSED, "Nevypnutý budík", NotificationManager.IMPORTANCE_DEFAULT);
            nm.createNotificationChannel(ch);
        }
    }

    private Uri alarmUri() {
        Uri u = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        return u;
    }

    private void startSound() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "spitalik:medAlarm");
            wake.acquire(RING_MS + 10000);
        } catch (Exception ignored) {}
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            player.setDataSource(this, alarmUri());
            player.setLooping(true);
            player.prepare();
            player.start();
        } catch (Exception e) {
            if (player != null) { try { player.release(); } catch (Exception ignored) {} }
            player = null;
        }
        try {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            long[] pattern = {0, 800, 600};
            if (vibrator != null && vibrator.hasVibrator()) {
                AudioAttributes va = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 1), va);
                else vibrator.vibrate(pattern, 1, va);
            }
        } catch (Exception ignored) {}
    }

    private void silence() {
        handler.removeCallbacks(timeout);
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
        if (vibrator != null) { try { vibrator.cancel(); } catch (Exception ignored) {} vibrator = null; }
        if (wake != null) { try { if (wake.isHeld()) wake.release(); } catch (Exception ignored) {} wake = null; }
    }

    /** Budík nikto nevypol: stíchne a ostane obyčajná notifikácia, ktorá otvorí appku. */
    private void ringTimeout() {
        String json = current;
        finishRinging();
        if (json == null) return;
        AlarmStore.pushEvent(this, "missed", json);
        try {
            JSONObject a = new JSONObject(json);
            Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            // Budík k návšteve: klepnutie otvorí appku priamo na návšteve.
            PendingIntent pi = a.optBoolean("open") ? AlarmActivity.openPi(this, json, 3)
                    : PendingIntent.getActivity(this, 3, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification n = new NotificationCompat.Builder(this, CHANNEL_MISSED)
                    .setSmallIcon(R.drawable.ic_stat_alarm)
                    .setContentTitle(a.optString("title", "Spitalik Medication & Visits Tracker"))
                    .setContentText(a.optString("body", ""))
                    .setContentIntent(pi)
                    .setAutoCancel(true)
                    .build();
            getSystemService(NotificationManager.class).notify(a.optInt("id"), n);
        } catch (Exception ignored) {}
    }

    private void finishRinging() {
        silence();
        current = null;
        currentId = 0;
        AlarmActivity.closeAll();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        silence();
        current = null;
        currentId = 0;
        super.onDestroy();
    }
}
