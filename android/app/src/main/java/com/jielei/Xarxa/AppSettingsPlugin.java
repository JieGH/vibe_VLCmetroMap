package com.jielei.Xarxa;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Opens this app's page in system Settings (used to re-enable denied location), and sets the system bars to the app's theme. */
@CapacitorPlugin(name = "AppSettings")
public class AppSettingsPlugin extends Plugin {
    static final String PREFS = "app_theme";
    static final String KEY_DARK = "dark";

    @PluginMethod
    public void open(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Unable to open app settings", e);
        }
    }

    @PluginMethod
    public void setTheme(PluginCall call) {
        boolean dark = call.getBoolean("dark", true);
        var prefs = getContext().getSharedPreferences(PREFS, 0).edit(); // read by MainActivity at the next cold start
        if (call.getBoolean("auto", false)) prefs.remove(KEY_DARK).apply();
        else prefs.putBoolean(KEY_DARK, dark).apply();
        ((MainActivity) getActivity()).applyBars(dark);
        call.resolve();
    }
}
