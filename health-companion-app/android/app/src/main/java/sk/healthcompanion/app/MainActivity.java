package sk.healthcompanion.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HcReportPlugin.class); // tlač a zdieľanie prehľadu pre lekára
        registerPlugin(HcAlarmPlugin.class);  // budíky k časom užitia liekov
        super.onCreate(savedInstanceState);
    }
}
