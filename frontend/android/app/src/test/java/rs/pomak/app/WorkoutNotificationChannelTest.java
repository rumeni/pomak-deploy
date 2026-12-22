package rs.pomak.app;

import android.app.Notification;
import android.app.NotificationManager;
import org.junit.Test;
import static org.junit.Assert.*;

public class WorkoutNotificationChannelTest {
    private static final int NO_OVERRIDE = -1000; // Framework default channel visibility.

    @Test public void migratesOnlyOriginalUntouchedLowPriorityChannel() {
        assertTrue(WorkoutNotificationChannel.migrateLegacy(NotificationManager.IMPORTANCE_LOW,
            true, false, false, false, NO_OVERRIDE));
        assertFalse(WorkoutNotificationChannel.migrateLegacy(NotificationManager.IMPORTANCE_NONE,
            true, false, false, false, NO_OVERRIDE));
        assertFalse(WorkoutNotificationChannel.migrateLegacy(NotificationManager.IMPORTANCE_LOW,
            true, true, false, false, NO_OVERRIDE));
        assertFalse(WorkoutNotificationChannel.migrateLegacy(NotificationManager.IMPORTANCE_LOW,
            false, false, false, false, NO_OVERRIDE));
        assertFalse(WorkoutNotificationChannel.migrateLegacy(NotificationManager.IMPORTANCE_LOW,
            true, false, false, false, Notification.VISIBILITY_SECRET));
        assertFalse(WorkoutNotificationChannel.migrateLegacy(NotificationManager.IMPORTANCE_LOW,
            true, false, true, false, NO_OVERRIDE));
        assertFalse(WorkoutNotificationChannel.migrateLegacy(NotificationManager.IMPORTANCE_LOW,
            true, false, false, true, NO_OVERRIDE));
    }
}
