package rs.pomak.app;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.JSObject;
import java.lang.ref.WeakReference;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "WorkoutNotification")
public class WorkoutNotificationPlugin extends Plugin {
    private static WeakReference<WorkoutNotificationPlugin> instance = new WeakReference<>(null);

    @Override public void load() {
        instance = new WeakReference<>(this);
    }

    static void restChanged() {
        WorkoutNotificationPlugin plugin = instance.get();
        if (plugin != null) plugin.notifyListeners("restChanged", new JSObject());
    }

    @PluginMethod
    public void readRestEnd(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            JSObject result = new JSObject();
            result.put("restEnd", WorkoutRestEdits.read(getContext(), call.getString("id"),
                call.getLong("restEnd", 0L)));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void sync(PluginCall call) {
        String id = call.getString("id");
        Long startedAt = call.getLong("startedAt");
        Long restEnd = call.getLong("restEnd", 0L);
        if (id == null || id.isEmpty() || startedAt == null || startedAt <= 0) {
            call.reject("Invalid workout");
            return;
        }
        if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            getContext().stopService(new Intent(getContext(), WorkoutNotificationService.class));
            call.reject("Notifications disabled");
            return;
        }
        Intent intent = new Intent(getContext(), WorkoutNotificationService.class)
            .putExtra("id", id).putExtra("startedAt", startedAt.longValue())
            .putExtra("restEnd", restEnd == null ? 0L : restEnd.longValue());
        for (String key : new String[]{"name", "inProgress", "duration", "rest", "doneTitle", "doneBody", "restChannel",
                "exercise", "setDetail", "progressLabel", "nextLabel", "plusRest", "skipRest", "openLabel"}) {
            intent.putExtra(key, call.getString(key, ""));
        }
        intent.putExtra("doneSets", call.getInt("doneSets", 0))
            .putExtra("totalSets", call.getInt("totalSets", 0));
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                // Prepare the same sound channel even if Android later refuses to
                // promote the service; the Capacitor fallback can reuse it.
                WorkoutRestChannel.ensure(getContext(), intent.getStringExtra("restChannel"));
                WorkoutNotificationService.sync(getContext(), intent, error -> {
                    if (error == null) {
                        JSObject result = new JSObject();
                        result.put("restEnd", WorkoutRestEdits.read(getContext(), id, restEnd == null ? 0L : restEnd));
                        call.resolve(result);
                    }
                    else call.reject("Cannot start workout notification", error);
                });
            } catch (RuntimeException error) {
                call.reject("Cannot create workout notification", error);
            }
        });
    }

    @PluginMethod
    public void openRestSettings(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                getActivity().startActivity(WorkoutRestChannel.settings(getContext()));
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Cannot open rest notification settings", error);
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            if (Boolean.TRUE.equals(call.getBoolean("discard", false))) WorkoutRestEdits.clear(getContext());
            getContext().stopService(new Intent(getContext(), WorkoutNotificationService.class));
            call.resolve();
        });
    }
}
