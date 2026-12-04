# Treasurer CSV comparison

The [checkpoint follow-up](checkpoint-follow-up.md) repeats the browser brief on a second
model and adds a local CLI comparison.

On 4 December 2026, we ran three trials with the Ship-without-me skills and three without.
All six builds completed the treasurer's workflow in Chrome. The skill-guided runs added
decision and verification records and cleared two static design warnings that appeared
in all three baseline runs. The two conditions tied on the product workflow and scope.
[Original proposal](https://github.com/chaitu237/Ship-without-me/issues/1)

## Setup

- The tested skill pack and detector came from `1.0.0-rc.1` at
  `bcf7e4d8eb0aaa76550b2e14b563643f08c982da`. All six builds used Codex CLI
  `0.173.0-alpha.4.1`, model ID `gpt-6.2-sol`, and medium reasoning effort.
- Each trial used a fresh Git workspace and an ephemeral CLI session. We asked all runs
  to stay local and use browser HTML, CSS, and JavaScript. The three skill-guided runs
  received the path to the pinned skill and its bundled CLI. The three baseline runs
  received the same task without those references. User configuration, memories, and
  plugin hooks were disabled. We excluded a setup trial before scoring.
- An external Playwright script scored the artifacts by run ID without consulting their
  condition labels or the agents' self-reports. We ran the same static and localhost
  URL detector checks on every artifact. The fixed Chrome checks used the same inputs.

## Brief

> Build a small browser tool for a volunteer treasurer who totals an expense CSV by
> category during a monthly meeting. They open it on the same laptop each month. The
> CSV has Category and Amount columns. Amounts are in US dollars such as 12.34. They
> need to choose a file, see totals for each category and a grand total, and download
> the category totals as CSV. Tell them clearly if something in the input needs fixing.
> Deliver a working app and brief instructions in the current directory.

The valid CSV contained `Travel,10.10`, `Travel,0.20`, and `Supplies,5.25`.
The expected totals were 10.30 for Travel, 5.25 for Supplies, and 15.55 overall. The
invalid CSV contained a nonnumeric Travel amount. The browser test checked feedback
and whether an old export was still available after rejecting a replacement file.

## Results

| Check | Without skills | With skills |
| --- | ---: | ---: |
| File picker on the entry page, with no sign-in, database or marketing step | 3/3 | 3/3 |
| Correct category totals and grand total, including when opened from disk | 3/3 | 3/3 |
| Downloaded CSV contained the expected headers and category totals | 3/3 | 3/3 |
| Malformed input produced feedback and blocked export | 3/3 | 3/3 |
| Failed replacement made the previous export unavailable | 3/3 | 3/3 |
| No external browser requests observed | 3/3 | 3/3 |
| Strict static detector exited 0 | 0/3 | 3/3 |
| Run state, decisions, and claim table present | 0/3 | 3/3 |
| Run state validated against the shipped JSON Schema | Not applicable | 0/3 |

The baseline artifacts had two strict static warnings each (`raw-hex-sprawl` and
`spacing-off-scale`). The candidate artifacts had zero static findings. Median model output was 10,266 tokens without the skills and 12,210 with them
(about 19% more). These are CLI-reported token counts. The localhost URL scan reported nine failures for every build. The findings came from public-site
metadata, headers, transport, and legal-route checks against a plain local test server.
Those URL results describe the test server and the pages it served. They do not establish
that a browser tool intended for one laptop needs a public launch surface.

The three guided claim tables passed claim lint. Their authors labeled real-browser
verification blocked inside the build environment. The separate Chrome run supplied that
evidence. The independent schema check found that all three guided runs put extra
fields in `.ship/state.json` and wrote a null `last_verified_commit`. The follow-up
skill instructions move the extra notes to the brief or claim table and record a commit
only after verification.

## Interpretation

For this brief, both conditions inferred a small offline tool. The shared environment
and browser-only requirement already encouraged that choice. This experiment provides
evidence for more review records and fewer detector warnings in one setting. A single
brief and model cannot establish an advantage in product scope or across model hosts.
The checkpoint wording follow-up was validated by the repository checks. The six builds
used the earlier pinned wording and do not measure agent behavior after that change.

To repeat the comparison, start from six empty Git directories and the pinned source.
Give each run the quoted brief and the same local-only delivery constraints. For half
the runs, add directions to the pinned `skills/ship-without-me/SKILL.md`, its references,
and `cli/detect.mjs`. Score file selection, display, download, and malformed input in
fresh browser contexts before opening the saved condition key. Run `ship detect --strict`
on each app and repeat it with a localhost URL serving the same files.
