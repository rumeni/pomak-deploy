package rs.pomak.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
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
                "exercise", "setDetail", "progressLabel", "nextLabel", "minusRest", "plusRest", "skipRest", "openLabel"}) {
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
    public void workoutStatus(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                NotificationManager manager = getContext().getSystemService(NotificationManager.class);
                NotificationManagerCompat compat = NotificationManagerCompat.from(getContext());
                String id = WorkoutNotificationChannel.ensure(getContext(), call.getString("name", "Pomak"));
                int importance = NotificationManager.IMPORTANCE_DEFAULT;
                boolean hidden = false;
                if (Build.VERSION.SDK_INT >= 26) {
                    NotificationChannel channel = manager.getNotificationChannel(id);
                    if (channel != null) {
                        importance = channel.getImportance();
                        hidden = channel.getLockscreenVisibility() == Notification.VISIBILITY_SECRET;
                    }
                }
                boolean posted = false;
                for (StatusBarNotification current : manager.getActiveNotifications()) {
                    if (current.getId() == WorkoutNotificationService.ONGOING_ID) posted = true;
                }
                JSObject result = new JSObject();
                result.put("appEnabled", compat.areNotificationsEnabled());
                result.put("importance", importance);
                result.put("hidden", hidden);
                result.put("posted", posted);
                result.put("supportsPromotion", Build.VERSION.SDK_INT >= 36);
                result.put("promotionAllowed", Build.VERSION.SDK_INT >= 36 && compat.canPostPromotedNotifications());
                call.resolve(result);
            } catch (RuntimeException error) {
                call.reject("Cannot read workout notification settings", error);
            }
        });
    }

    @PluginMethod
    public void openWorkoutSettings(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                Intent intent;
                if (Boolean.TRUE.equals(call.getBoolean("promotion", false)) && Build.VERSION.SDK_INT >= 36) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
                } else if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
                    intent = WorkoutNotificationChannel.appSettings(getContext());
                } else {
                    intent = WorkoutNotificationChannel.settings(getContext(), call.getString("name", "Pomak"));
                }
                try {
                    getActivity().startActivity(intent);
                } catch (android.content.ActivityNotFoundException unavailable) {
                    getActivity().startActivity(WorkoutNotificationChannel.appSettings(getContext()));
                }
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Cannot open workout notification settings", error);
            }
        });
    }

    @PluginMethod
    public void appNotificationStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                getActivity().startActivity(WorkoutNotificationChannel.appSettings(getContext()));
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Cannot open notification settings", error);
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
