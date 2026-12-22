package rs.pomak.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Explicit, immutable notification actions. Never start a workout or open an activity. */
public class WorkoutRestActionReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        WorkoutNotificationService.onRestAction(intent);
    }
}
