# Android active workout notification

A workout saved in the local active-workout table drives the native foreground service. The
notification shows the workout name, duration and (when active) rest countdown. Both clocks are
rendered by Android, not by periodic WebView messages. The rest timer has a Pomak-green
chip and the notification requests the same brand accent; Android may still theme the icon
and card itself. During the final three seconds, the service plays one short preparation
tone per second (3, 2, 1), before the existing completion notification. The optional tones
respect channel mute, ringer mode and DND, and missed beats are not replayed. A rest uses a monotonic deadline, a
bounded partial wake lock, and an alarm backup; the exact-alarm setting already in Profile is
honored. Notification sound and vibration obey the user's Android notification channel, silent
mode and Do Not Disturb settings. The existing Capacitor local notification remains the fallback
if the native service cannot start. The bridge only acknowledges a startup after foreground
promotion and deadline scheduling have succeeded; a pending fallback survives until that
acknowledgement. Pomak uses a short two-tone cue in the rest channel, preserves explicitly
muted/custom sound and vibration settings from the old channel, and offers a direct channel
settings button in Profile.

Chrome/PWA also schedules three preparation tones and uses the equivalent Web Audio cue (unlocked during a workout gesture). When the
page is hidden and the user granted browser notification permission, it attempts a notification
through its service worker **while Chrome still executes the page**. A suspended/closed browser
cannot reliably run a deadline, show an ongoing status icon, or guarantee a lock-screen alert;
install the signed Android APK for that use case.

The service is not restarted by Android after force-stop or process termination. Reopening the
app restores the notification for the persisted active workout; an old, already expired rest
does not sound again. On Android 14+, ongoing notifications can be dismissed by the user and
aggressive battery management may delay timers, particularly without exact-alarm permission.
For future Play distribution, declare the foreground service's special-use purpose in Play Console.

## Device acceptance test (Android 7+; particularly Android 13–16)

1. Install the debug APK, open Pomak, start an empty or programmed workout, and allow
   notifications. Pull down the shade: Pomak icon, workout name, and advancing duration.
2. Confirm a set with a 60–90 second rest. Both clocks should appear, including the countdown.
3. Open another app, then lock the screen. Expect three short preparation tones at 3, 2, 1 seconds, then one audible/vibrating notification at expiry
   (when allowed by system settings), and the ongoing workout should no longer show a rest.
4. Tap either notification from another screen, or when opening the app. Expect the active workout.
5. Change a running rest by +15 / −15, skip it, and shorten it below zero. Only actual expiry
   should alert; skipped and superseded deadlines should not alert later.
6. Save, discard, replace, and log out with an active workout. No old workout notification or
   pending rest alarm should remain. A replacement should show its own name and timer.
7. Try with notifications denied; the app workout and on-screen rest must still function.
   Try with exact alarms denied, and then granted; deep idle may delay approximate alarms.
8. Verify English and Serbian text, dark/light notification shades, and a large system font.

## Browser acceptance test

1. Open the web app in Chrome, start a workout, confirm a set, and wait for the rest to expire.
   Expect three short preparation tones followed by the two-tone cue and vibration if supported by the device; the screen and global
   observer must not play two cues.
2. With the site notification permission granted (Profile → Browser rest notifications),
   switch Chrome to the background during an active rest. If the browser still runs the
   page at expiry, expect a notification that opens the workout. Do not treat this as a
   guaranteed background alarm; verify the Android APK separately.
3. Skip, extend and shorten a rest; stale or restored deadlines must not sound repeatedly.

## Notification setup and categories

On Android, signed-in users who have not enabled or explicitly declined notifications
see the one-time "Stay in the loop" setup on a main tab. It requests the shared
Android runtime permission and registers FCM for the initiating account only on
Firebase-enabled builds. A debug build without Firebase offers the local workout
notification only. The profile contains an Android permissions/settings entry,
the existing push opt-in and the workout and exact alarm settings. System-level
lock-screen, floating notification and Live Update settings remain under the
user's control.

Android push channels (server tag mapping in `backend/notifications/push.py`):
- `pomak-messages`: messages (high importance).
- `pomak-sessions`: session changes and reminders.
- `pomak-plans`: training and nutrition updates.
- `pomak-coach`: other coaching activity.

During a rest the expanded notification has −15 s, +15 s and Skip actions. A
shortening to zero completes the rest with its normal end cue; Skip remains
silent. Tapping the notification body opens the active workout. Edits are
persisted until acknowledged by IndexedDB, and stale action intents cannot
apply again after a reversal.

Device checks for a release candidate: grant/deny the system permission, decline
the setup and reopen the profile, switch lock-screen/floating notifications off
and back on, receive a message while foreground and locked, tap it to open the
conversation, exercise −15/+15/Skip with the phone locked, and verify the
in-app countdown on unlock. FCM and Google login require the Firebase-enabled,
trusted production build; the PR debug APK is for local workout testing.
