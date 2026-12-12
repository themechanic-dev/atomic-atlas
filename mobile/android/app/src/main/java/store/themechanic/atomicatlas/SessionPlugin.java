package store.themechanic.atomicatlas;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tells the page whether Android is starting the screen again (after it stopped the page's
 * renderer, or closed the app in the background to free memory) rather than the user opening
 * the app. Only then does the page put back the last setup it saved (app/state/session.ts).
 */
@CapacitorPlugin(name = "Session")
public class SessionPlugin extends Plugin {
    @PluginMethod
    public void restored(PluginCall call) {
        boolean restored = MainActivity.recreated;
        if (getActivity() instanceof MainActivity) ((MainActivity) getActivity()).markPageAsked(restored);
        JSObject result = new JSObject();
        result.put("restored", restored);
        call.resolve(result);
    }
}
