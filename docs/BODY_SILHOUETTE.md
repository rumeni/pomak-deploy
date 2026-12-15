# "Kako izgledaš": body outline and projection

An approximate drawing of the body from the person's own data, now and where it is heading.
It is opt-in and frontend only: nothing new is stored on the server, and nothing leaves the
phone.

## Where
- **Napredak › Telo card.** A "Kako izgledaš" row. Once turned on, it shows a small outline.
- **`/napredak/telo`.**
  - Before it is turned on: an explanation with "Prikaži" and "Ne sada".
  - After: now beside in 4, 8, 12, 16 or 24 weeks, or the goal; "Isključi prikaz" turns it off.
- **Weight goal form.** With the outline on: now beside the typed goal weight.

The choice is kept per account on the device (`pomak.silhouette.<user id>`), like other
per-device preferences.

## The outline (`bodyModel.ts`, `Silhouette.tsx`)
- **Model.** Half-widths per level (neck to ankle and the arms) come from a base shape per sex at
  a BMI of 22. Each level follows the BMI with its own exponent: the waist most, the shoulders
  least. BMI is clamped to 15–45.
- **Measurements.** A measured waist, hip or chest circumference replaces the model width (as an
  ellipse). It is kept within ±40 % of the model, so a typo cannot draw a cartoon.
- **Drawing.** An SVG with smooth Catmull-Rom outlines, a front view, decorative for screen
  readers (the numbers carry the meaning).
- **Comparison.** The future outline is drawn over a dashed outline of today, so small changes
  stay visible.

## The projection
**Weekly rate:**
- **With a calorie target:** (kcal − energy use) · 7 / 7700. Energy use is the app's own estimate
  (`explanation.tdee`). A coach's or manual target without one uses Mifflin-St Jeor × 1.375.
- **Coach target wording:** "Ako se pridržavaš plana ishrane koji ti je postavio trener".
- **Without a target:** 0.5 % of body weight a week toward the weight goal (0.25 % gaining).
- **Without either:** no projection, and a link to set a goal.
- **Cap:** never faster than 1 % of body weight a week losing, or 0.5 % gaining.

**Always a range:**
- 0.6× to 1.1× of the rate, because plans rarely go exactly;
- it stops at the weight goal;
- it is never a single number or a promise.

**Not shown:** BMI categories, any "ideal" body, comparisons with others, or blaming words.

## On a coach's profile: "Kako bi to izgledalo kod tebe"
A signed-in athlete who turned on the outline sees, on a coach's profile (first tab, under the
client results), their own outline now and in 4, 8, 12 or 16 weeks.
- **Pace.** The real average of the coach's clients who shared a weight result: the results
  summary, from at least five clients. It is capped at the safe limits and shown as a range. It is
  never a number typed by the coach.
- **Not enough results.** The card says so and shows no projection.
- **Missing own data** (sex, height, weight): the card says what is needed.
