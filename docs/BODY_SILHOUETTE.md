# "Kako izgledaš": body model, version 2 (3D)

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

## On a coach's profile: "Kako bi to izgledalo kod tebe"
- **Results are tagged on the server when a client shares** (`Transformation.service`, `.goal`;
  `coaching.0023`):
  - the service, only when one service agreement covered the whole measured interval;
  - the goal, only when the client's nutrition goal was the same over the whole interval
    (legacy goals mapped).
  Otherwise the result is not attributed. Values sent by the app are ignored, and re-sharing
  recomputes both.
- **The profile shows the spread, not an average** (`results.distributions`):
  - by goal and comparable length (1–8, 9–16, 17–30, 31–60 weeks), coach-wide and per package;
  - median and middle half (25th to 75th percentile) of the relative weight change, with the
    typical length;
  - only for groups of at least 10 clients;
  - losing and gaining are never mixed, and results without a goal are left out.
- **The card applies that spread to the viewer's own measured body.**
  - It is a percentage of their weight, held to the weekly limits, for the length those results
    actually took: no extrapolation.
  - The viewer's own goal is shown first, and a package with its own results can be chosen.
- **The card says so:** results are shared by clients who choose to, more often by those who
  did well.

## 3D model
- **Source.** MakeHuman's base mesh and its "universal" shape targets (min, average or max
  muscle × min, average or max weight, young adult, per sex), released as **CC0** in 2020.
- **Build.** `tools/body3d/build_body_model.py` downloads them from one pinned commit, keeps only
  the body surface (13 380 vertices), averages the three young-adult ethnic targets into a neutral
  base, and writes `frontend/public/body3d/{male,female}.bin` (float32 base, uint16 triangles,
  int16 shape deltas; about 0.4 MB compressed each) and `meta.json`. The license is in
  `public/body3d/LICENSE.txt`, and the credit in Profil › Izvori podataka.
- **Sliders** (`body3dModel.ts`):
  - **"weight"** follows fat mass against a reference body (BMI 22; 18 % or 28 % fat);
  - **"muscle"** follows the fat-free mass index against what is usual at that fat percentage,
    so a strong lean person and a heavy untrained one look different.
  The blending of the eight shapes is MakeHuman's own (each slider spreads over min, average
  and max).
- **Rendering** (`Body3D.tsx`, three.js): one canvas for one or two bodies.
  - Clay material and soft studio light with a floor shadow, in both themes.
  - Turned by dragging, while vertical swipes still scroll. Rendered only on change.
  - It frees the GPU when it leaves the screen. Bodies are spaced by their real width.
- **Loading.** three.js loads only with this screen (a separate chunk, about 130 KB compressed);
  the model is fetched on demand and not precached.
- **Fallback.** Without WebGL, or if the model cannot be fetched, the flat outline is shown
  (`BodyFigures`).
