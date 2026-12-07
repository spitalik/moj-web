package sk.healthcompanion.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Po reštarte telefónu alebo aktualizácii appky systém budíky zabudne, preto sa naplánujú znova. */
public class AlarmBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
            AlarmStore.restoreAll(c);
        }
    }
}
