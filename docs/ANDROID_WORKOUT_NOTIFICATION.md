# Android active workout notification

A workout saved in the local active-workout table drives the native foreground service. The
notification shows the workout name, duration and (when active) rest countdown. Both clocks are
rendered by Android, not by periodic WebView messages. A rest uses a monotonic deadline, a
bounded partial wake lock, and an alarm backup; the exact-alarm setting already in Profile is
honored. Notification sound and vibration obey the user's Android notification channel, silent
mode and Do Not Disturb settings. The existing Capacitor local notification remains the fallback
if the native service cannot start. Web/PWA behavior is unchanged.

The service is not restarted by Android after force-stop or process termination. Reopening the
app restores the notification for the persisted active workout; an old, already expired rest
does not sound again. On Android 14+, ongoing notifications can be dismissed by the user and
aggressive battery management may delay timers, particularly without exact-alarm permission.
For future Play distribution, declare the foreground service's special-use purpose in Play Console.

## Device acceptance test (Android 7+; particularly Android 13–16)

1. Install the debug APK, open Pomak, start an empty or programmed workout, and allow
   notifications. Pull down the shade: Pomak icon, workout name, and advancing duration.
2. Confirm a set with a 60–90 second rest. Both clocks should appear, including the countdown.
3. Open another app, then lock the screen. At expiry expect one audible/vibrating notification
   (when allowed by system settings), and the ongoing workout should no longer show a rest.
4. Tap either notification from another screen, or when opening the app. Expect the active workout.
5. Change a running rest by +15 / −15, skip it, and shorten it below zero. Only actual expiry
   should alert; skipped and superseded deadlines should not alert later.
6. Save, discard, replace, and log out with an active workout. No old workout notification or
   pending rest alarm should remain. A replacement should show its own name and timer.
7. Try with notifications denied; the app workout and on-screen rest must still function.
   Try with exact alarms denied, and then granted; deep idle may delay approximate alarms.
8. Verify English and Serbian text, dark/light notification shades, and a large system font.
