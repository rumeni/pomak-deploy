# Weekly workout goal and streak

The athlete chooses how many workouts a week he wants (1–14). The app shows this week's
progress, a seven-day overview, the current and longest run of successful weeks, the weeks
before and how the goal changed.

## Source of truth

Nothing is counted separately. Each request recomputes the result from two sources:
- `training.WorkoutSession`: the workouts;
- `progress.Goal` rows of kind `workouts_per_week`: the goal history, which already existed.

An edit, a deletion or a workout synced late from the offline queue is therefore reflected at
once.

**Valid workout.** A finished workout with at least one confirmed set. Each `WorkoutSession` row
counts once (the outbox id makes a retried upload the same row).

**Which day.**
- New workouts carry `utc_offset_minutes`, the device's clock at the start, sent by the app.
- The workout counts on that local day. Moving to another time zone later never moves old
  workouts to other weeks.
- Workouts from older app versions (no offset) count by Europe/Belgrade, as before.
- The column is nullable, with a CHECK of -840..840.

**Week.** Monday to Sunday on the athlete's calendar. The app sends its own date as `today`
(accepted within a day of UTC), so the server knows which week is "this" week for him. This
covers transitions between months and years.

## Goal of a week

The goal in effect during the week: the latest goal set on or before its Sunday and not closed
before its Monday.
- **Not retroactive.** Weeks before the first goal have no goal, and none is invented for them.
  A changed goal applies from the week of the change; earlier weeks keep theirs.
- **Changing the goal.** `PUT /api/progress/weekly-goal/ {target, today}`:
  - closes the active goal (`abandoned`, `closed_on = today`) and starts a new one from `today`,
    under a per-user lock;
  - a second change on the same day corrects that day's goal in place;
  - the same value changes nothing.
- **Stopping.** `DELETE /api/progress/weekly-goal/?today=` closes the active goal. Following
  weeks have no goal.
- `profile.weekly_workouts_target` (the starting questions) is only a suggestion for the first
  goal, never a goal.

## Streak

- A week is successful when its workouts reach its goal.
- A week without a goal, or below it, ends a run.
- **Current streak:** the run of successful weeks up to last week, plus this week once it is
  reached. This week never breaks it while it is still going.
- **Longest streak:** the longest run in the history.
- Rest days do not matter: only the weekly total does.

## API

`GET /api/progress/streak/?today=YYYY-MM-DD` returns:
- the active goal, plus the suggestion from the starting questions;
- this week: count, target, remaining, days left, the seven days, and the ids of the workouts
  counted;
- the current and longest streak;
- the last 26 weeks and up to 20 goal changes.

It always runs the same few queries, however long the history.

## App

- **Home:** the "Nedeljni cilj" card (progress, seven days, the streak and one sentence). Without
  a goal it offers to set one.
- **Napredak:** the section with both streaks, changing or stopping the goal, earlier weeks and
  the goal history. The general goals list no longer repeats the workouts goal.
- **Offline.** Workouts still in the outbox count at once on their own local day. A workout being
  deleted offline stops counting. The server's ids prevent counting one twice (`withPending`).
- **Feedback.**
  - The sentences are calm: what is left, or that every workout counts. Never blame.
  - Reaching the goal gives one light haptic tap in the Android app, once per account and week,
    and none when the system asks for reduced motion.
  - The progress bar animates only with `motion-safe`.

**Not counted:** coach-only scheduled sessions (calendar bookings) and workouts without sets.
