package sk.universaltracker.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // vlastný plugin appky (nahrávanie trasy na pozadí); musí sa zaregistrovať pred super.onCreate
        registerPlugin(TrackRecorderPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
