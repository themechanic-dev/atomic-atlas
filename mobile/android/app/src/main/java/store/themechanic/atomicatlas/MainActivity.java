package store.themechanic.atomicatlas;

import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    /** When the page was last started again after its renderer stopped, to avoid a loop. */
    private static long lastRecovery = 0;
    /**
     * True when Android recreated this screen from saved state (after recreate() below, or
     * after it closed the app in the background); false when the user opened the app.
     */
    static volatile boolean recreated = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugins are registered before the bridge starts.
        registerPlugin(SpeechPlugin.class);
        registerPlugin(AssistantPlugin.class);
        registerPlugin(PopulationPlugin.class);
        registerPlugin(SessionPlugin.class);
        recreated = savedInstanceState != null;
        super.onCreate(savedInstanceState);
        // If the system stops the page's renderer (for example to free memory while the
        // assistant runs, or while another app is in front), the page is started again
        // instead of the whole app closing, and it puts back what the user had set up.
        // A second stop soon after is left to crash, so a fault at start cannot loop.
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                long now = SystemClock.elapsedRealtime();
                if (lastRecovery != 0 && now - lastRecovery < 30_000) return false;
                lastRecovery = now;
                // Android calls this only from 8 on; the check keeps the build honest for Android 7.
                boolean crashed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail.didCrash();
                Log.w("AtomicAtlas", "The page renderer stopped (crash: " + crashed + "); starting the page again.");
                recreate();
                return true;
            }
        });
    }
}
