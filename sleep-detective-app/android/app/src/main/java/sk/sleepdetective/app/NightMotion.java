package sk.sleepdetective.app;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;

/**
 * Pohyb počas noci z akcelerometra (aktigrafia), keď telefón leží na matraci.
 *
 * Číta akcelerometer asi 20× za sekundu v dávkach (snímač ich zbiera sám a appku budí raz za 10 s), takže
 * procesor to takmer nezaťaží. Pre každých 30 sekúnd (epocha) si drží:
 *   act  – priemerná odchýlka veľkosti zrýchlenia od pomaly sa meniaceho priemeru (m/s²): drobné pohyby tela,
 *   peak – najväčšia takáto odchýlka (m/s²): otočenie, vstávanie,
 *   tilt – o koľko stupňov sa zmenil smer gravitácie oproti predchádzajúcej epoche (telefón niekto zdvihol
 *          alebo prevrátil).
 * Veľkosť zrýchlenia nezávisí od toho, ako telefón leží. Nič sa neposiela mimo telefónu; appka si epochy
 * vyzdvihuje spolu so snímkami zvuku a uloží z nich len súhrn noci.
 * Gyroskop sa nepoužíva: na matraci pridá len málo a stojí viac energie.
 */
final class NightMotion implements SensorEventListener {
    static final long EPOCH_MS = 30000;
    private static final int MAX_EPOCHS = 16 * 3600 * 1000 / (int) EPOCH_MS;   // 16 hodín
    private static final int PERIOD_US = 50000, LATENCY_US = 10000000;      // 20 Hz, dávky po 10 s

    private final SensorManager sm;
    private final Sensor acc;
    private HandlerThread th;

    private final long[] et = new long[MAX_EPOCHS];
    private final float[] eact = new float[MAX_EPOCHS], epeak = new float[MAX_EPOCHS], etilt = new float[MAX_EPOCHS];
    private int en = 0;

    // rozpracovaná epocha
    private long epochEnd = 0;
    private double sum = 0, peak = 0, gx = 0, gy = 0, gz = 0;
    private int cnt = 0;
    private double ema = -1;             // pomalý priemer veľkosti zrýchlenia (gravitácia)
    private double px, py, pz;           // smer gravitácie v predchádzajúcej epoche
    private boolean havePrev = false;

    NightMotion(Context ctx) {
        sm = (SensorManager) ctx.getSystemService(Context.SENSOR_SERVICE);
        acc = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
    }

    /** Či telefón akcelerometer má. */
    boolean available() { return acc != null; }

    void start() {
        if (acc == null) return;
        th = new HandlerThread("SleepDetective-motion");
        th.start();
        sm.registerListener(this, acc, PERIOD_US, LATENCY_US, new Handler(th.getLooper()));
    }

    void stop() {
        if (acc == null) return;
        sm.unregisterListener(this);
        if (th != null) th.quitSafely();
        th = null;
        synchronized (this) { closeEpoch(); }
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        if (e.values == null || e.values.length < 3) return;
        // čas udalosti (od štartu telefónu) prepočítame na čas hodín
        long t = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - e.timestamp) / 1000000L;
        double x = e.values[0], y = e.values[1], z = e.values[2];
        double m = Math.sqrt(x * x + y * y + z * z);
        synchronized (this) {
            if (epochEnd == 0) epochEnd = (t / EPOCH_MS + 1) * EPOCH_MS;
            while (t >= epochEnd) { closeEpoch(); epochEnd += EPOCH_MS; }
            if (ema < 0) ema = m;
            double dev = Math.abs(m - ema);
            ema += (m - ema) * 0.02;   // asi 2,5 s pri 20 Hz
            sum += dev; cnt++;
            if (dev > peak) peak = dev;
            gx += x; gy += y; gz += z;
        }
    }

    private void closeEpoch() {
        if (cnt == 0) return;
        float tilt = 0;
        double n = Math.sqrt(gx * gx + gy * gy + gz * gz);
        if (n > 0) {
            double ux = gx / n, uy = gy / n, uz = gz / n;
            if (havePrev) tilt = (float) Math.toDegrees(Math.acos(Math.max(-1, Math.min(1, ux * px + uy * py + uz * pz))));
            px = ux; py = uy; pz = uz; havePrev = true;
        }
        if (en < MAX_EPOCHS) {
            et[en] = epochEnd - EPOCH_MS;
            eact[en] = (float) (sum / cnt);
            epeak[en] = (float) peak;
            etilt[en] = tilt;
            en++;
        }
        sum = 0; peak = 0; cnt = 0; gx = gy = gz = 0;
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) { }

    /** Epochy od indexu from. */
    synchronized Epochs epochs(int from) {
        Epochs r = new Epochs();
        int f = Math.max(0, Math.min(from, en)), n = en - f;
        r.from = f;
        r.t = new long[n]; r.act = new float[n]; r.peak = new float[n]; r.tilt = new float[n];
        System.arraycopy(et, f, r.t, 0, n); System.arraycopy(eact, f, r.act, 0, n);
        System.arraycopy(epeak, f, r.peak, 0, n); System.arraycopy(etilt, f, r.tilt, 0, n);
        return r;
    }

    static final class Epochs { int from; long[] t; float[] act, peak, tilt; }
}
