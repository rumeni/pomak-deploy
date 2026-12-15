# "Kako izgledaš": body outline, version 2

An approximate drawing of the body from the person's own measurements: how it changed and where
it is heading. It is opt-in, computed on the phone, and uses no photos. Version 2 answers the
review of #152 (goal, fat vs. muscle, measured circumferences, arbitrary range, caps, loading
before consent, edge cases).

## Opt-in and data
- The drawing is computed on the phone. Measurements entered on this screen are saved to the
  account like every Progress measurement (and visible to a coach the person shares measurements
  with); the form says so before saving.
- Nothing is fetched before the person taps "Prikaži": measurements, targets and goals load with
  `enabled` only after opt-in.
- The choice is kept per account on the device (`pomak.silhouette.<user id>`).
- The screen asks for what the estimate needs:
  - weight;
  - neck and waist;
  - hips for women.
  It explains how to measure each, and saves them as ordinary measurements. Neck is a new
  measurement kind (`progress.0006`, 20–70 cm).

## Body composition (`bodyModel.ts`)
- **U.S. Navy circumference method** (metric). Body fat % comes from height, neck and waist (and
  hips for women). The typical error is about ±3–4 %. Impossible inputs (neck ≥ waist, a result
  outside 3–60 %) give no value instead of a guess.
- **Fallback** without those measurements: Deurenberg (1991), from BMI, age and sex. It is labelled
  as a rough estimate.
- **The outline follows fat and lean mass separately.** Fat widens the waist and hips most; lean
  mass shows at the shoulders, arms and thighs. Two people of the same weight look different. A
  measured waist, hip or chest circumference overrides the model, within ±40 %.

## How you changed
A slider over the days with a weight shows the outline as measured then, beside today's.
- **A day with its own neck and waist** (measured that very day): the Navy estimate for that day.
- **Otherwise:** worked back from today's measured body, with the weight difference counted as
  80 % fat. This is marked "~".

## Where you are heading
- **The person's own trend.** A least-squares line through their weights of the last 10 weeks,
  one per date (a same-day correction is not another weighing), once there are at least 4
  weighing dates spanning at least 21 days. The forecast starts from the line's value today,
  with one time origin for the centre and the interval; a goal ahead limits both ends.
  - The range is an **80 % prediction interval** for a single weighing (Student's t), so it is
    wider with noisier data and further out.
  - It replaces version 1's fixed 0.6×–1.1× factors.
  - When the range is wider than 6 kg, the screen explains why and how to narrow it.
- **Without a trend:** a conditional calculation, "Ako se pridržavaš plana (X kcal)…". It is the
  plan's rate against the app's energy estimate (or Mifflin-St Jeor × 1.375), shown as "oko"
  and explicitly not a forecast.
- **Safe limits per week.** At most 1 % of *that week's* weight losing, 0.5 % gaining, so long
  periods compound. Both ends of the range stay within them. A weight goal stops the change only
  when it lies in the direction of travel.

## What changes, by goal
The goal comes from the nutrition target, or from a clear trend (≥ 0.2 kg/week).

| Goal | How the weight change splits |
|---|---|
| Losing | 80 % fat, 20 % lean (with training and enough protein) |
| Gaining | lean share 60 / 45 / 30 % (beginner / intermediate / advanced), capped by a monthly lean-gain potential of 1 / 0.5 / 0.25 % of body weight (the conservative end of Aragon's model) |
| Recomposition, maintenance | nothing beyond the weight change: a fat-for-muscle trade does not show on a scale, so it is not drawn without evidence |
| Gaining without a muscle goal | mostly fat (25 % lean) |

These shares are shown on the screen as assumptions ("Pretpostavka: …").

## Limits, stated in the app
It is an approximate picture, not a measurement; every body changes differently. It shows no BMI
categories, no "ideal" body, no comparisons and no blame.
