package rs.pomak.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

/** The persistent workout and the audible rest-done alert are separate notification categories. */
final class WorkoutNotificationChannel {
    static final String ID = "active-workout-v2";
    static final String LEGACY = "active-workout";

    // Upgrade only the untouched, low-importance channel from the earlier app.
    // Never create a new channel to circumvent an explicitly blocked/silenced category.
    static boolean migrateLegacy(int importance, boolean canCheckUserChoice, boolean userSetImportance,
            boolean customSound, boolean vibration, int visibility) {
        return canCheckUserChoice && importance == NotificationManager.IMPORTANCE_LOW &&
            !userSetImportance && !customSound && !vibration &&
            visibility != Notification.VISIBILITY_SECRET &&
            visibility != Notification.VISIBILITY_PRIVATE && visibility != Notification.VISIBILITY_PUBLIC;
    }

    static String ensure(Context context, String name) {
        if (Build.VERSION.SDK_INT < 26) return ID;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel existing = manager.getNotificationChannel(ID);
        if (existing != null) return ID;
        NotificationChannel legacy = manager.getNotificationChannel(LEGACY);
        if (legacy != null && !migrateLegacy(legacy.getImportance(), Build.VERSION.SDK_INT >= 29,
                Build.VERSION.SDK_INT >= 29 && legacy.hasUserSetImportance(),
                legacy.getSound() != null || (Build.VERSION.SDK_INT >= 30 && legacy.hasUserSetSound()),
                legacy.shouldVibrate(), legacy.getLockscreenVisibility())) return LEGACY;
        NotificationChannel channel = new NotificationChannel(ID, name, NotificationManager.IMPORTANCE_DEFAULT);
        // Normal visual importance (including lock screen), no buzzing or sound on set updates.
        // Android still honors the user's device-wide lock-screen / DND preferences.
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
        if (legacy != null) {
            try {
                manager.deleteNotificationChannel(LEGACY);
            } catch (SecurityException ignored) {
                // Android may still associate a foreground notification with the old channel.
                // Keeping that unused category is preferable to breaking the workout.
            }
        }
        return ID;
    }

    static Intent settings(Context context, String name) {
        if (Build.VERSION.SDK_INT >= 26) {
            String id = ensure(context, name);
            return new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, id);
        }
        return appSettings(context);
    }

    static Intent appSettings(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            return new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        }
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + context.getPackageName()));
    }
}
