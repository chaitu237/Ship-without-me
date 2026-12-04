# Phase 3 — Verification by Evidence & Adversarial Floor

1. **Deterministic static gate first:** Run `ship detect --strict --plain` before LLM review so zero reasoning tokens are spent rediscovering static defects. Never silence a new finding with `ship-disable`.
2. **Evidence table (`.ship/CLAIMS.md`):** Record every claim as a table row:
   `| Claim | Command run | Actual output |`
   Any claim without a command or with contradicting output must be labeled `not verified`.
3. **Adversarial `must not` proofs:** Happy-path evidence is rejected for `must not` requirements. Construct the exact failing input (duplicate record, malformed CSV, expired token, wrong tenant) and verify it is rejected, or mark it `unverified`.
4. **Non-happy-path floor (by profile):**
   - `spike`: invalid input + missing data.
   - `standard`: invalid input, missing data, duplicate submit, permission denied, network/timeout error, partial failure.
   - `strict`: all 10 cases (invalid input, missing data, duplicate submit, expired auth, permission denied, network failure, dependency timeout, partial success, concurrent update, rollback).
5. **Claim-table lint:** Run `ship verify-claims --plain`. It checks table consistency, not whether the command ran or the output is authentic; inspect the underlying evidence separately.
6. **Re-check Phase 0c:** Verify the build does not trigger the upfront failure condition saved in `.ship/state.json`.

7. **Record the verified revision:** Set `last_verified_commit` after verification only if the verified product changes are in a Git commit. For an uncommitted working tree or a new repository with no commit, omit the optional field if there is no prior verified commit. Keep the evidence in `.ship/CLAIMS.md` and recheck the affected artifacts when resuming.
