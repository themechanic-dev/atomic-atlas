package store.themechanic.atomicatlas;

import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;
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
    /**
     * Set when the page given the setup back stopped soon after: the screen recreate() starts
     * next begins empty. The saved state alone does not carry this: a screen already in the
     * background is not asked to save its state again before it is recreated, so Android hands
     * the next screen the state saved when the app went to the background, in which the page
     * had asked (found by the second review, 12/12).
     */
    private static volatile boolean startEmptyNext = false;
    /** Between onStart and onStop: the screen is in front (it may be paused under a dialog). */
    private boolean inFront = false;
    /** Set when the page stopped while the screen was in the background: it starts again in onStart. */
    private boolean restartOnStart = false;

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
        recreated = !startEmptyNext && savedInstanceState != null && savedInstanceState.getBoolean(PAGE_ASKED, false);
        startEmptyNext = false;
        pageAsked = recreated;
        super.onCreate(savedInstanceState);
        // If the system stops the page's renderer (for example to free memory while the
        // assistant runs, or while another app is in front), the page is started again
        // instead of the whole app closing, and it puts back what the user had set up.
        // If the page that was given the setup back stops again within RESTORE_SETTLE_MS,
        // the next one starts empty instead (the setup may be what stops it). A second stop
        // soon after an empty start is left to crash, so a fault at start cannot loop. A page
        // that stops while the app is in the background starts again when it comes back.
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // A WebView of a screen already replaced (see onDestroy): no page of the user's
                // is in it, so nothing starts again; it only has to go. Left unhandled, Android
                // closed the whole app on the next stop after a restore (12/12).
                if (isDestroyed() || bridge == null || view != bridge.getWebView()) {
                    destroyWebView(view);
                    return true;
                }
                // Android calls this only from 8 on; the check keeps the build honest for Android 7.
                boolean crashed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail.didCrash();
                // In the background the page starts again only when the app comes back to the
                // front. A new page there only took memory while the system was short of it, and
                // when the system stopped it again within a minute that counted as a fault of the
                // setup, so the user came back to an empty map (second review, 12/12). The
                // assistant's engine stops with the page: it holds 1.3 to 2.7 GB, and no page is
                // left to read its answer (third review, 12/12).
                if (!inFront) {
                    destroyWebView(view);
                    closeAssistant();
                    restartOnStart = true;
                    Log.w("AtomicAtlas", "The page renderer stopped in the background (crash: " + crashed
                        + "); the page starts again when the app comes back to the front.");
                    return true;
                }
                long now = SystemClock.elapsedRealtime();
                boolean diedSoonAfterRestore = restoredAt != 0 && now - restoredAt < RESTORE_SETTLE_MS;
                if (!diedSoonAfterRestore && lastRecovery != 0 && now - lastRecovery < 30_000) return false;
                lastRecovery = now;
                restoredAt = 0;
                // The next page starts empty: pageAsked for the state saved now, startEmptyNext in
                // case the screen goes to the background before recreate() reaches it.
                if (diedSoonAfterRestore) {
                    pageAsked = false;
                    startEmptyNext = true;
                }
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

    @Override
    public void onStart() {
        super.onStart();
        inFront = true;
        if (restartOnStart) {
            restartOnStart = false;
            Log.i("AtomicAtlas", "Starting the page again now that the app is in front.");
            recreate();
        }
    }

    @Override
    public void onStop() {
        inFront = false;
        super.onStop();
    }

    @Override
    public void onDestroy() {
        WebView view = bridge == null ? null : bridge.getWebView();
        super.onDestroy();
        // recreate() keeps the screen's window, and then Capacitor never destroys this screen's
        // WebView (it does so only when the window goes): it stayed alive next to the new
        // screen's, on the same renderer (measured 12/12, Android 15: 2 WebViews after one
        // restore), and when that renderer stopped Android closed the app.
        destroyWebView(view);
    }

    /** Ends this screen's assistant engine, also one still loading, without waiting for it. */
    private void closeAssistant() {
        PluginHandle handle = bridge == null ? null : bridge.getPlugin("Assistant");
        if (handle != null && handle.getInstance() instanceof AssistantPlugin) {
            ((AssistantPlugin) handle.getInstance()).close();
        }
    }

    private static void destroyWebView(WebView view) {
        if (view == null) return;
        ViewParent parent = view.getParent();
        if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
        view.destroy();
    }
}
