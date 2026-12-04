---
description: Derive the product shape, build the first-value loop, and verify with ship detect without pausing for routine questions.
---

Invoke the `ship-without-me` skill at `${CLAUDE_PLUGIN_ROOT}/skills/ship-without-me/SKILL.md`.
For every `ship` command, run `node "${CLAUDE_PLUGIN_ROOT}/cli/detect.mjs"` from the user’s project.

- Derive the minimal product shape first—do not scaffold auth, billing, or landing pages the brief did not ask for.
- Take sensible defaults without asking routine questions; log every architectural decision and rationale in `.ship/DECISIONS.md`.
- Maintain `.ship/state.json` at phase boundaries so interrupted runs resume cleanly.
- Before claiming completion, run applicable tests and `ship detect --strict --plain`; `ship verify-claims --plain` lints the evidence table but does not authenticate it. Do not insert new `ship-disable` waivers.
- Lead the final report with what needs the user's attention first (open gaps, `unverified (env-blocked)` items) rather than what went well.
