# Android live workout notification

The native foreground service observes the same saved IndexedDB workout as the
web UI. The notification is silent while training, with Android chronometers that
don't require a JavaScript tick every second. The expanded view displays the next
open set (superset rounds included), the entered/suggested numbers and confirmed
exercise/set progress. No set is confirmed or edited by the notification.

During a rest, **+15 s** and **Skip** work without launching the activity. The
receiver is private; each immutable PendingIntent identifies the workout and
deadline. Native edits are stored before updating the monotonic timer; the
Capacitor bridge imports them only if the saved workout and prior rest still
match. The existing rest-completion cue and fallback remain in place. Opening
the notification routes to the existing active-workout page.

Workout details remain private under Android's lock-screen visibility settings.
The compact layout targets the restricted 48dp content area on Android 12+;
the expanded layout uses system text styles (including dark mode), a Pomak green
rest chip and progress bar, and system action buttons.

## Device acceptance (debug APK)

- Android 12, 13+ (permission granted and denied), and Android 16; light/dark
  system theme, compact/expanded notification, large text and long workout names.
- Start an empty workout, add exercise, confirm a set and inspect both layouts.
  Verify the exercise/set progress, weight/reps, and timed/cardio sets; verify
  superset rounds, and all-completed workouts.
- Lock the device mid-rest; tap +15 s repeatedly, then reopen the app and check
  the persisted rest end. Repeat with Skip. Confirm the next rest starts normally.
- Let the rest expire with the screen locked; expect the existing single sound/
  vibration (according to channel/DND settings), no cue at the old extended end.
- Confirm stale actions from another workout don't affect the current workout.
  Finish, discard, replace, and sign out: no lingering workout notification.
- Enable notification redaction on the lock screen and verify details stay hidden.
- Repeat while offline and with the precise-alarm permission denied.
- Confirm desktop/PWA workout behavior is unchanged.

No separate iOS implementation is included. The pure workout snapshot can be
reused by an ActivityKit/WidgetKit adapter later.

## Lock-screen visibility

New installs use the normal-importance `active-workout-v2` category with no
default sound or vibration; repeated updates remain non-alerting. The app only
migrates an untouched low-importance legacy category and honors explicit user
settings, including blocked/hidden channels. The rest-completion sound remains
on its separate channel. Android's device-wide lock-screen, DND, notification
permissions and OEM policy always take precedence.

On Android 16+, when allowed, the system's promoted Live Update template
replaces the custom RemoteViews (the latter cannot be promoted). The template
uses the OS chronometer: rest countdown during a rest, workout duration otherwise,
with the next set and progress text. Earlier versions or unsupported/unavailable
promotion use the rich compact/expanded layout.

Profile > Workout on lock screen links to the active notification category and,
when available, Live Update settings. An active workout shows a settings shortcut
when Android reports a blocked/minimized/hidden category, denied permission, or
no posted notification after startup. The app cannot inspect or override the
device-wide lock-screen card/icon choice; even a successfully posted notification
may be hidden there. Test both unlocked notification shade and locked screen.

For the device where the original report occurred, inspect the notification
category, global lock-screen cards/alerts-only settings, and notification access.
On Android 16 test promoted mode enabled and disabled; verify the countdown,
actions, progress text, and that finishing removes the notification in both modes.
