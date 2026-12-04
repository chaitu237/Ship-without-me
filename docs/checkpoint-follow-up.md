# Follow-up on the treasurer comparison

This follow-up checks the revised checkpoint guidance on another model and adds
a headless product brief. It uses the `1.0.0-rc.1` skill pack at
`554c571b9e0cb1d19db5f5eb6601946415f03482` and Codex CLI
`0.173.0-alpha.4.1` with `gpt-6.1-sol` at medium reasoning effort.
The [original comparison](treasurer-comparison.md) used `gpt-6.2-sol`.

## Set-up and acceptance checks

All runs started in separate empty Git directories. Both conditions used ephemeral
sessions with user configuration, memories, and plugins disabled. Each guided run
could read the pinned Ship skill and invoke the matching executable. The baseline runs
received the same brief without those directions. External checks scored the resulting
artifacts before using the condition labels to summarize the results.

- **Treasurer browser tool.** One run per condition repeated the same brief and the
  original Chrome checks for exact totals, CSV export, invalid input, and opening
  directly from disk. This pair checks whether the original result repeats once on a
  different model.
- **Library donation CLI.** Three runs per condition received a brief for a library
  volunteer who needs weekly totals from JSON input. Each record has a category and
  a count of copies. The requested deliverable was a local Node CLI that reports
  category and overall totals as JSON and returns a useful error for invalid input.
  The external checker invoked each documented entry point. It expected Fiction 7,
  History 2, and overall 9 from the same valid file. It also ran tests for malformed
  JSON, a nonarray payload, and missing, negative, and fractional counts. Each invalid
  file had to return a nonzero exit with stderr and no partial JSON on stdout.
- **Run state.** The saved JSON from each guided build was checked separately against
  the shipped schema. The app's normal entry point and state are independent checks.

## Results

| Completed-run check | Without skills | With skills |
| --- | ---: | ---: |
| Browser import, totals, export, invalid input and direct opening passed | 1/1 | 1/1 |
| Browser app passed strict static detection | 0/1 | 1/1 |
| Library CLI returned the expected report and rejected all invalid cases | 3/3 | 3/3 |
| Library CLI passed strict static detection | 3/3 | 3/3 |
| Run state matched the shipped schema | No state generated | 4/4 |

Every app reached its requested scope as a local tool. In the browser pair, the baseline
had the same design warnings as the earlier baselines (`raw-hex-sprawl` and
`spacing-off-scale`). The guided build had zero static warnings. The plain local HTTP
test server gave both browsers the same nine live failure findings for features a
public deployment would provide. In the headless brief, the two conditions tied on
the functional checks and static detector. Their JSON keys differ because the brief
specified totals and JSON output without naming keys.

The guided builds recorded their decisions and checks. All four guided builds using
the revised wording emitted valid state. The earlier three guided runs emitted
invalid state. The follow-up changed the model as well as wording, so it cannot
isolate the wording's effect. One additional guided library attempt hit a
provider-capacity error before writing an app. It was replaced with a fresh run under
the same settings and is excluded from the completed-build counts.

## Release check

`1.0.0-rc.2` adds schema diagnostics to `ship doctor`. Earlier versions reported
success for a readable checkpoint with a null verified commit and unknown fields.
The new check reports invalid fields and returns nonzero while preserving the saved
file. The workflow asks agents to run the check after writing their final checkpoint.
The builds above predate this CLI change. The installed-package check and repository
regression suite exercise the new behavior separately.

This follow-up covers two briefs across two Codex model IDs when read with the original
comparison. The browser replication adds one pair on the second model and the library
brief contributes three pairs on that model. These observations establish what the
sampled builds did. Broader host compatibility and skill effectiveness need their own
behavioral evidence.
