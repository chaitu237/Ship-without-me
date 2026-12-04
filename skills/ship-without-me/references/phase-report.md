# Phase 4 — Headline-First Reporting & Handoff

1. **Never bury critical gaps:** Deferred nice-to-haves go in `.ship/ROADMAP.md`. Any open `must-not-break` gap stays out of `ROADMAP.md`, caps `completion_state` at `"done, gaps logged"`, and becomes the first line of the report.
2. **Generate run summary:** Run `ship report` to verify phase state, claim counts, and logged events.
3. **Final report order:**
   1. **Needs your attention first** (open critical gaps, `unverified (env-blocked)` items, any waivers needing approval).
   2. **Verification summary** (exact pass/fail counts from `ship detect --strict` and `ship verify-claims`).
   3. **Key decisions** (2–4 highest-impact entries from `.ship/DECISIONS.md`).
4. **Checkpoint:** Update `.ship/state.json` to `current_phase: "complete"` and final `completion_state`. Record open critical gaps using the schema’s `open_critical_gaps` field. Leave verification details in `.ship/CLAIMS.md`.
5. **Check the saved checkpoint:** Run `ship doctor` after writing it. Correct any state errors before reporting the final status.
