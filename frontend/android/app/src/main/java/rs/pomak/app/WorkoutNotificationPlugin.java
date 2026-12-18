package rs.pomak.app;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "WorkoutNotification")
public class WorkoutNotificationPlugin extends Plugin {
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
        for (String key : new String[]{"name", "inProgress", "duration", "rest", "doneTitle", "doneBody", "restChannel"}) {
            intent.putExtra(key, call.getString(key, ""));
        }
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                // Prepare the same sound channel even if Android later refuses to
                // promote the service; the Capacitor fallback can reuse it.
                WorkoutRestChannel.ensure(getContext(), intent.getStringExtra("restChannel"));
                WorkoutNotificationService.sync(getContext(), intent, error -> {
                    if (error == null) call.resolve();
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
        getContext().stopService(new Intent(getContext(), WorkoutNotificationService.class));
        call.resolve();
    }
}
