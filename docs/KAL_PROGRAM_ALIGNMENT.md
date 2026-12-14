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


## 10 December clarification (supersedes earlier unspecified-rest and leg-raise decisions)

The expert's follow-up recommends 2–4 minutes for compound movements, up to 2 minutes for isolation, RPE 7–8 (2–3 reps in reserve), technical failure for the specified dips, lateral raises for "letenje", lying leg raises for beginners and hanging leg raises for intermediate/advanced when prescribed. Choose editable defaults of 180 s / 90 s and RPE 7.5; no numeric RPE for the explicitly technical-failure set or the timed plank. Exercise classification is an implementation judgment; core and accessory work uses 90 s. The revised keys carry r2 so existing imported routines are not silently replaced. No change to set counts or other exercise prescriptions.

The nutrition v4 update is described in KALORIJSKI_METOD.md. The previous expert questions about reference weight, sex-specific tiers and fat percentage are superseded; the remaining explicit assumptions are documented there.


## 14 December full audit (PR #134)

Independent extraction of 154 source prescriptions from the six original Word tables matches the existing ordered set/rep sequence (FNV-1a `42c82d40`). The previous reported high-to-low fly discrepancy was not present: beginner male day B uses high-to-low and male Upper 1 uses low-to-high, as written. Male Upper 2's unqualified dumbbell row is mapped to the new bilateral row because VEŽBE.docx explicitly distinguishes it from one-arm rows; only that program gets an r3 key. Other keys and all imported routines are retained. The 12 standalone workouts have 80 prescriptions; independent source digest `134b0b1e` includes the per-side marker. The standalone `3x8+8` maps to 8 reps per side, not 16 per side. Push-ups to failure have no fixed rep target or RPE. Generic cable curl does not force a bar attachment.
