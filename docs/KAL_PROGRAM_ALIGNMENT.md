# Kal program alignment — December 2026

Scope: corrections to the existing suggested-program catalogue, not a new product feature.
Source: revised **POMAK PROGRAMI.docx**, received 7 December 2026 at 17:43 (local time), superseding the 15:48 version. Six variants, 20 distinct workouts, 154 exercise prescriptions. Three full-body days for beginners, four Upper/Lower days for intermediates, three PPL workouts repeated twice for advanced users, both sexes.

## Decisions and source ambiguities

- Preserve exercise order, set counts, rep ranges and four 30-second planks as written (four sets per plank prescription).
- Male beginner dips: two sets to technical failure; exercise note and no numeric rep target. Do not invent a target RPE, load or rest time where the source does not specify one.
- "Letenje" in male beginner day 2: interpreted as dumbbell lateral raise. "Podizanje nogu" without a specified position: lying leg raise. "Čučanj" without an equipment modifier: barbell back squat. "Iskorak" without direction: existing forward dumbbell lunge. "Lat široki hvat" maps to the existing wide-overhand pulldown; "Lat uski hvat" to the existing close-grip pulldown, unless the source expressly says underhand. "Lat mašina" uses the existing pulldown. "Potisak bučicama" on female Upper 1: flat dumbbell bench press. Confirm these interpretations with Kal.
- Existing seated dumbbell shoulder press, cable triceps pushdown (straight-bar note where prescribed), rope pushdown, cable curl (bar attachment note) and other equivalent library rows reused.
- Six missing exercise variants seeded additively: high-to-low cable fly, Smith calf raise, weighted Roman-chair crunch, dumbbell sumo goblet squat, cable hip abduction and narrow underhand pulldown. Bilingual technique instructions are Pomak-authored, not quotations or expert-approved text.
- Versioned program keys prevent old imports or partially completed import attempts from being mistaken for the new revision. Existing user routines, schedules and history remain unchanged. Existing import UX copies editable workouts; it does not automatically schedule them.
- Missing or archived exercise means the affected suggestion is withheld rather than offered incomplete.

## Nutrition and remaining validation

Existing msj-v3 implementation handles sex/experience, protein tiers, fat range and carb > protein guard. Do not change reference-weight and experience boundaries or percentage/range conflict precedence without expert confirmation. The original note leaves the 12–24 month boundary unspecified. Validate high-body-mass/deficit examples with Kal.

Existing coach program picker shows reasons for unavailable workouts and private exercise handling is subject to collaboration rules; verify actual coach and athlete flows on mobile. No additional business capability is introduced by this change.

CI, Codex review and real-device verification are required before rollout.
