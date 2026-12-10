# Pomak action feedback – first iteration

One professional diary, simple entry. No AI-themed iconography or full-screen celebrations for ordinary operations.

- **Queued**: the diary's local outbox transaction completed. Use a clock and explicitly say synchronization is pending/automatic. Do not imply server confirmation.
- **Success**: acknowledged server operation, e.g. publishing a coach meal plan or saving a reusable meal. Checkmark, concrete message.
- **Info**: no operation, e.g. nothing to copy.
- **Error**: visible and actionable; do not automatically hide errors.
- Routine confirmations are brief, dismissible and nonmodal. Floating notices disappear after five seconds. A coach's plan confirmation is inline, removed when the draft changes. Do not block core flows.
- No automatic praise for calorie restriction or overshooting a nutrient target. Achievement celebrations, if added later, must represent meaningful verified progress, not merely repeated logging or consuming more. Support reduced-motion preferences and avoid confetti by default.
- Keep private information scoped to the current authenticated user and relevant day; never replay a past action on reload.

This PR applies these rules to the nutrition diary and coach daily meal-plan editor. The reusable component is available for incremental adoption elsewhere. Training saves, record celebrations, onboarding, booking, and marketplace confirmations are follow-up work; no global toast provider or notification queue is added yet.
