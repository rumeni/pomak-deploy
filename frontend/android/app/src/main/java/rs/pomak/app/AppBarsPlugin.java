package rs.pomak.app;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The status and gesture bars in the theme chosen in the app. From Android 15 they have no colour of
 * their own: the window shows behind them, and Capacitor paints it by the phone's theme, so a dark app
 * on a light phone got white icons on a white bar. Older versions keep their coloured status bar.
 */
@CapacitorPlugin(name = "AppBars")
public class AppBarsPlugin extends Plugin {
    private Integer color;
    private boolean dark;

    @PluginMethod
    public void setTheme(PluginCall call) {
        final int parsed;
        try {
            parsed = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException | StringIndexOutOfBoundsException error) {
            call.reject("color");
            return;
        }
        final boolean wantsDark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getBridge().executeOnMainThread(() -> {
            color = parsed;
            dark = wantsDark;
            apply();
            call.resolve();
        });
    }

    /** Turning the phone or its own theme makes Capacitor paint the window again; ours comes after it. */
    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        getActivity().getWindow().getDecorView().post(this::apply);
    }

    private void apply() {
        if (color == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        Window window = getActivity().getWindow();
        View view = window.getDecorView();
        view.setBackgroundColor(color);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, view);
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
    }
}
