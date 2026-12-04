# Phase 0 — Framing & Failure Condition

1. **Derive the real user and job:** In `.ship/BRIEF.md`, state who uses the product and the primary workflow they must finish.
2. **Name the failure condition (Phase 0c):** Write one concrete sentence describing what would make the build *technically complete and practically useless* (e.g., "An invoice tool that rounds totals with floating-point math or allows duplicate invoice numbers").
3. **List `must-not-break` invariants:** Add 2–4 hard constraints to `.ship/BRIEF.md` that require adversarial verification (not happy-path tests).
4. **Select supporting skills:** Pick only the minimal supporting skills from `skills/registry.json` required by the product surfaces.
5. **Checkpoint:** Write `current_phase: "phase-1-plan"`, `failure_condition`, and `selected_skills` to `.ship/state.json`. Use only fields defined by the bundled `schemas/state.schema.json`. Keep notes and invariants in `.ship/BRIEF.md`.
