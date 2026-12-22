package rs.pomak.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;

/** Stable identifiers also used by the server's FCM payload. Android owns user preferences. */
final class PushNotificationChannels {
    static void ensure(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel legacy = manager.getNotificationChannel("fcm_fallback_notification_channel");
        create(context, manager, legacy, "pomak-messages", R.string.push_messages, NotificationManager.IMPORTANCE_HIGH);
        create(context, manager, legacy, "pomak-sessions", R.string.push_sessions, NotificationManager.IMPORTANCE_DEFAULT);
        create(context, manager, legacy, "pomak-plans", R.string.push_plans, NotificationManager.IMPORTANCE_DEFAULT);
        create(context, manager, legacy, "pomak-coach", R.string.push_coach, NotificationManager.IMPORTANCE_DEFAULT);
    }

    private static void create(Context context, NotificationManager manager, NotificationChannel legacy,
            String id, int name, int importance) {
        // Don't reset an existing category or override an explicit legacy mute.
        if (manager.getNotificationChannel(id) != null) return;
        if (legacy != null && (legacy.getImportance() < NotificationManager.IMPORTANCE_DEFAULT ||
                (Build.VERSION.SDK_INT >= 29 && legacy.hasUserSetImportance()))) {
            importance = Math.min(importance, legacy.getImportance());
        }
        NotificationChannel channel = new NotificationChannel(id, context.getString(name), importance);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        if (legacy != null) {
            channel.setSound(legacy.getSound(), legacy.getAudioAttributes());
            channel.setVibrationPattern(legacy.getVibrationPattern());
            channel.enableVibration(legacy.shouldVibrate());
            if (legacy.getLockscreenVisibility() == Notification.VISIBILITY_SECRET) {
                channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
            }
            channel.setShowBadge(legacy.canShowBadge());
        }
        manager.createNotificationChannel(channel);
    }
}
