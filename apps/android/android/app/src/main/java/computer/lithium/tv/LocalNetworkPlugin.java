package computer.lithium.tv;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Android 17's local network permission (`lib/localNetwork.ts` on the web side): its state, asking
 * for it, and Android's settings once it no longer asks. Below Android 17 it is always granted.
 *
 * States: `granted`; `prompt` (never asked); `denied` (refused, Android still asks); `blocked`
 * (refused and Android no longer shows its dialog, or a TV without one).
 */
@CapacitorPlugin(name = "LocalNetwork", permissions = @Permission(alias = "localNetwork", strings = { LocalNetworkPlugin.PERMISSION }))
public class LocalNetworkPlugin extends Plugin {
    static final String PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK";
    /** Android 17, the first to protect the local network. */
    private static final int ANDROID_17 = 37;
    private static final String ASKED = "asked";

    /** The last state told to the web UI, to tell it of changes made in Android's settings. */
    private String told;

    /** Whether the app may reach the local network (NearbyPlugin waits for it). */
    static boolean allowed(Context context) {
        return Build.VERSION.SDK_INT < ANDROID_17 || ContextCompat.checkSelfPermission(context, PERMISSION) == PackageManager.PERMISSION_GRANTED;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("local-network", Context.MODE_PRIVATE);
    }

    /**
     * Android doesn't say "won't ask again": refused after being asked, with no rationale to show,
     * is it.
     */
    private String current() {
        if (allowed(getContext())) return "granted";
        if (!prefs().getBoolean(ASKED, false)) return "prompt";
        return ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), PERMISSION) ? "denied" : "blocked";
    }

    private void answer(PluginCall call) {
        told = current();
        JSObject result = new JSObject();
        result.put("state", told);
        call.resolve(result);
    }

    @PluginMethod
    public void state(PluginCall call) {
        answer(call);
    }

    /** Shows Android's dialog, unless it's granted or Android no longer asks. Answers the new state. */
    @PluginMethod
    public void request(PluginCall call) {
        String state = current();
        if (state.equals("granted") || state.equals("blocked")) {
            answer(call);
            return;
        }
        prefs().edit().putBoolean(ASKED, true).apply();
        requestPermissionForAlias("localNetwork", call, "requested");
    }

    @PermissionCallback
    private void requested(PluginCall call) {
        answer(call);
    }

    /** Lithium's page in Android's settings, where Permissions → Nearby devices allows it. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** Back from Android's settings: tells the web UI when the state changed there. */
    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (told == null) return;
        String state = current();
        if (state.equals(told)) return;
        told = state;
        JSObject change = new JSObject();
        change.put("state", state);
        notifyListeners("change", change);
    }
}
