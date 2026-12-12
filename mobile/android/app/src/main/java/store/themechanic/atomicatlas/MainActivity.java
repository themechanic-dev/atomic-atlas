package store.themechanic.atomicatlas;

import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    /** When the page was last started again after its renderer stopped, to avoid a loop. */
    private static long lastRecovery = 0;
    /** When a page was last given the user's setup back (SessionPlugin), or 0. */
    private static volatile long restoredAt = 0;
    /**
     * A page given the setup back whose renderer stops again sooner than this starts empty
     * instead: the setup itself may be what stops it (as desktop/pageRetry.ts on a computer).
     */
    private static final long RESTORE_SETTLE_MS = 60_000;
    /** Saved with the screen's state once its page has asked whether to put the setup back. */
    private static final String PAGE_ASKED = "atomicatlas.pageAsked";
    /**
     * True when Android recreated this screen from saved state (after recreate() below, or
     * after it closed the app in the background) and its page had already asked at start-up;
     * false when the user opened the app. A page that stopped before it asked has nothing of
     * this run to put back: what is stored may be an earlier run's, which the next page clears.
     */
    static volatile boolean recreated = false;
    /** Whether this screen's page has asked (SessionPlugin), or the screen it replaces had. */
    private volatile boolean pageAsked = false;

    /** Called by SessionPlugin when the page asks at start-up; `restored`: what it was told. */
    void markPageAsked(boolean restored) {
        pageAsked = true;
        restoredAt = restored ? SystemClock.elapsedRealtime() : 0;
    }

    @Override
    public void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putBoolean(PAGE_ASKED, pageAsked);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugins are registered before the bridge starts.
        registerPlugin(SpeechPlugin.class);
        registerPlugin(AssistantPlugin.class);
        registerPlugin(PopulationPlugin.class);
        registerPlugin(SessionPlugin.class);
        recreated = savedInstanceState != null && savedInstanceState.getBoolean(PAGE_ASKED, false);
        pageAsked = recreated;
        super.onCreate(savedInstanceState);
        // If the system stops the page's renderer (for example to free memory while the
        // assistant runs, or while another app is in front), the page is started again
        // instead of the whole app closing, and it puts back what the user had set up.
        // If the page that was given the setup back stops again within RESTORE_SETTLE_MS,
        // the next one starts empty instead (the setup may be what stops it). A second stop
        // soon after an empty start is left to crash, so a fault at start cannot loop.
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                long now = SystemClock.elapsedRealtime();
                boolean diedSoonAfterRestore = restoredAt != 0 && now - restoredAt < RESTORE_SETTLE_MS;
                if (!diedSoonAfterRestore && lastRecovery != 0 && now - lastRecovery < 30_000) return false;
                lastRecovery = now;
                restoredAt = 0;
                // Saved with the screen's state below: false makes the next page start empty.
                if (diedSoonAfterRestore) pageAsked = false;
                // Android calls this only from 8 on; the check keeps the build honest for Android 7.
                boolean crashed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail.didCrash();
                Log.w("AtomicAtlas", "The page renderer stopped (crash: " + crashed + "); starting the page again"
                    + (diedSoonAfterRestore ? ", empty (it stopped soon after its setup was put back)." : "."));
                recreate();
                return true;
            }
        });
        // Back (the button or the gesture) first closes what is open on top of the map: a
        // window, the point read-out (the page's window.__atomicAtlasBack, app/ui/back.ts).
        // With nothing open the app goes to the background, keeping the user's setup, as
        // Android does for apps opened from the home screen, instead of closing.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView view = bridge == null ? null : bridge.getWebView();
                if (view == null) {
                    moveTaskToBack(true);
                    return;
                }
                view.evaluateJavascript(
                    "(function(){try{return !!(window.__atomicAtlasBack&&window.__atomicAtlasBack());}catch(e){return false;}})()",
                    closed -> {
                        if (!"true".equals(closed)) moveTaskToBack(true);
                    });
            }
        });
    }
}
