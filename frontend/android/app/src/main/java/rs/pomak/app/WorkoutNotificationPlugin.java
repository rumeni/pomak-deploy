package rs.pomak.app;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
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
                // Updating an existing foreground service does not require launching another
                // service from the background (Android 12+ can prohibit new launches).
                if (!WorkoutNotificationService.updateIfRunning(intent)) {
                    ContextCompat.startForegroundService(getContext(), intent);
                }
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("Cannot start workout notification", e);
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), WorkoutNotificationService.class));
        call.resolve();
    }
}
