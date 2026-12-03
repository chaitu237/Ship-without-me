# Phase 0 — Framing & Failure Condition

1. **Derive the real user and job:** State in 2 lines who uses the product and the primary workflow they must finish end-to-end.
2. **Name the failure condition (Phase 0c):** Write one concrete sentence describing what would make the build *technically complete and practically useless* (e.g., "An invoice tool that rounds totals with floating-point math or allows duplicate invoice numbers").
3. **List `must-not-break` invariants:** Capture 2–4 hard constraints that require adversarial verification (not happy-path tests).
4. **Select supporting skills:** Pick only the minimal supporting skills from `skills/registry.json` required by the product surfaces.
5. **Checkpoint:** Write `current_phase: "phase-1-plan"`, `failure_condition`, and `selected_skills` to `.ship/state.json`.
