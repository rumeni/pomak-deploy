package rs.pomak.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

/** Dedicated short workout cue; Android still owns sound, volume and DND preferences. */
final class WorkoutRestChannel {
    static final String ID = "rest-timer-v2";
    private static final String LEGACY = "rest-timer";

    static Uri sound(Context context) {
        // Use a stable resource name across signed APK updates and keep the resource
        // reachable for release resource shrinking.
        String name = context.getResources().getResourceEntryName(R.raw.workout_rest_done);
        return Uri.parse("android.resource://" + context.getPackageName() + "/raw/" + name);
    }

    static void ensure(Context context, String name) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel(ID) != null) return;
        NotificationChannel legacy = manager.getNotificationChannel(LEGACY);
        NotificationChannel channel = new NotificationChannel(ID, name,
            legacy == null ? NotificationManager.IMPORTANCE_HIGH : legacy.getImportance());
        Uri sound = sound(context);
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION).build();
        if (legacy != null) {
            // Migrate the default cue, but preserve an intentionally silent channel,
            // a custom sound, vibration choices and importance; never bypass DND automatically.
            Uri previous = legacy.getSound();
            if (!RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION).equals(previous)) {
                sound = previous;
                if (legacy.getAudioAttributes() != null) attributes = legacy.getAudioAttributes();
            }
            if (legacy.getVibrationPattern() != null) channel.setVibrationPattern(legacy.getVibrationPattern());
            channel.enableVibration(legacy.shouldVibrate());
            channel.setShowBadge(legacy.canShowBadge());
            channel.setLockscreenVisibility(legacy.getLockscreenVisibility());
        } else {
            channel.enableVibration(true);
        }
        channel.setSound(sound, attributes);
        manager.createNotificationChannel(channel);
    }

    static Intent settings(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            String channel = manager.getNotificationChannel(ID) != null ? ID :
                manager.getNotificationChannel(LEGACY) != null ? LEGACY : null;
            Intent intent = new Intent(channel != null ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS :
                Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            if (channel != null) intent.putExtra(Settings.EXTRA_CHANNEL_ID, channel);
            return intent;
        }
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + context.getPackageName()));
    }
}
