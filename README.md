# Ship-without-me

> This checkout is a `1.0.0-rc.2` release candidate. The npm `latest` package can be an
> older release; to try these changes before publication, run `node cli/detect.mjs --help`
> from this checkout or install its packed tarball locally.

**Ship apps from limited context.** Skills that derive the right answer instead of listing
options, and a checker that needs no model.

[![npm](https://img.shields.io/npm/v/ship-without-me.svg)](https://www.npmjs.com/package/ship-without-me)
[![CI](https://github.com/chaitu237/Ship-without-me/actions/workflows/ci.yml/badge.svg)](https://github.com/chaitu237/Ship-without-me/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-green.svg)](package.json)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

Most AI-built apps work and still are not launchable. Blank link previews. Default page
titles. No privacy page. A demo login that leaks. An "AI feature" that is a text box.
A form that loses twenty minutes of typing on a validation error.

This approaches that gap with **35 agent skills** for product decisions and **`ship detect`**,
a zero-dependency static and URL smoke checker. It needs no model or API key. A clean
detector run is not proof that an application is secure or ready to launch.

The registry contains three core skills, 30 conditional skills, and two orchestrators.
Conditional skills are selected by what is true about *this* product, so a local music
player does not get a login screen and a marketing page it never needed, and a CLI does
not get a theme.

---

## Install

### Claude Code

```bash
/plugin marketplace add chaitu237/Ship-without-me
/plugin install ship@ship-without-me
```

The Claude plugin includes its matching CLI. Its skills run that CLI from the plugin
installation directory with Node. For a manual run, pack the checkout with `npm pack`,
install the resulting tarball in your project, and invoke `npm exec -- ship init` there.

The plugin includes `/ship-without-me`, `/ship-with-me`, and `/ship-check`, with supporting
skills available on demand.

### Any agent that reads `AGENTS.md`

Cursor, Windsurf, Cline, Kiro, Zed, Copilot, Amp, Jules and others read a root-level
instruction file. For a lightweight instruction layer, copy:

```bash
curl -O https://raw.githubusercontent.com/chaitu237/Ship-without-me/main/AGENTS.md
```

The full skills and product guidance require the repository or a supported plugin install;
the single file alone is not the complete pack. Per-host rule files (`.cursor/rules/`, `.clinerules/`, `.kiro/steering/`, `.windsurf/rules/`,
`.github/copilot-instructions.md`) are in the repo if you prefer them. All are generated
from `AGENTS.md`, so they never disagree with it. See
[docs/portability.md](docs/portability.md).

### The checker, with no agent at all

```bash
npx ship-without-me detect --url https://your-app.com
```

No account, no token, no install step. Add it to CI the same way:

```yaml
- uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
  with: { node-version: 22 }
- run: npx ship-without-me detect --strict
```

Or run it straight from a clone, since it has zero dependencies:

```bash
git clone https://github.com/chaitu237/Ship-without-me.git
node Ship-without-me/cli/detect.mjs --url https://your-app.com
```

### Codex and Gemini CLI

`.codex-plugin/plugin.json` and `gemini-extension.json` ship in the repo. Point your host
at the clone; both read `skills/` directly.

---

## Verify it installed

```bash
npx ship-without-me detect --help
```

That should print the rule groups. In an agent, ask it to *"list the ship skills you can
see"* — this repository contains 35 skill directories.

## The two ways to build

### `/ship-without-me`

You give a prompt and leave.

```text
/ship-without-me a job-tracking app for a car repair shop
```

The skill guides the host agent to derive the product shape, build a first-value loop,
verify it, and record its decisions. Host capabilities and user authorization determine
whether deployment or any other external action is possible. A materially ambiguous brief
can require a resumable stop rather than a guess.

The three properties that make an unattended run trustworthy: every decision is
**defaulted rather than invented**, every decision is **written down with its reason**, and
every claim of "done" is **a command that exited zero**.

Before it builds anything it scales its own depth (a one-line change does not get the full
protocol), derives the **product shape** — work tool, personal product, two-sided,
analytical, developer tool, internal system, automation, or content — writes the **failure
condition** that would make the build technically complete and practically useless, walks a
**leverage ladder** to find what already exists, and compares **routes that differ in kind**
before committing to one with a named fallback and switch condition.

Each build phase then runs three roles in a fixed order: **builder → scope review → quality
review**. Scope review asks "is this what was asked, and nothing else" — it fails on a
missing requirement *and* on a feature nobody asked for. Quality review only starts once
scope review passes, because judging how well something is built before knowing whether it
is the right thing means polishing work you are about to throw away.

### `/ship-with-me`

You have references and want a say.

```text
/ship-with-me build something like this   [screenshot.png]   [competitor.com]
```

It reads your references first — theme, accent, layout, nav, copy — then asks only the
questions whose answers would actually change the build, one at a time, each carrying a
recommendation and a reason. Usually three to six. Nothing is built until you say go.

**It never asks what it can look up.** If you hand it a screenshot, it does not ask what
your brand colour is.

---

## `ship detect`

A deterministic, zero-dependency checker. Rules are heuristics, and uncovered surfaces are
reported as not checked. The skills have not all been behaviorally evaluated.

```bash
npx ship-without-me detect                       # auto-detects the repo and the URL
npx ship-without-me detect --url https://…       # check a deployed site
npx ship-without-me detect --rules launch,api    # one group
npx ship-without-me detect --json                # for CI
npx ship-without-me detect --strict              # warnings fail too

# Release candidate: run from the clone, with --dir pointing at your project.
node cli/detect.mjs detect --dir ../your-project --changed --base main
node cli/detect.mjs verify-claims --dir ../your-project
```

`ship init` creates local run state and preserves existing records. `ship doctor` checks
that the saved state matches the bundled schema and that the companion files exist.
`ship report` summarizes the run. `ship skill-new <slug>` creates a starting skill and case.
`--sarif` and `--format github` provide machine-readable findings. A `.shiprc.json` can
set `maxDepth`, `profile` (`spike`, `standard`, or `strict`), `disabledRules`, and
relative path-prefix `ignore` entries. A strict profile applies strict mode. In a Git
checkout, tracked files and unignored untracked files are scanned; symlinks are skipped.
Live-page rules need a reachable URL. JSON coverage lists applicable and skipped rules
for the selected scope. An entirely inapplicable selection exits 2 with `pass: false`.

For `--changed --base <revision>`, the base revision must exist in the local clone.

```text
ship detect  repo · https://example.com

  ✗ default-title           <title> is the framework default: "React App"
  ✗ no-og-image             no og:image — every shared link renders blank
  ✗ no-h1                   zero <h1> in served HTML
  ✗ float-money             money column declared FLOAT — use integer minor units
  ✗ tenant-from-request     tenant id read from the request, not the session
  ⚠ css-bloat               84 KB CSS — utility-framework purge likely misconfigured
  ⚠ no-empty-state          1 list view renders a collection with no empty state

  5 failed · 2 warnings
```

Waive any rule inline, with a reason:

```html
<!-- ship-disable no-h1: intentional SPA shell, prerender covers the landing route -->
```

Strict mode requires local waivers to match a reviewed baseline, recorded with
`ship baseline-waivers --approve`. The baseline is a record, not proof of who approved it.
Exit codes: `0` clean · `1` findings · `2` usage or nothing to check · `3` unapproved waiver. Full rule reference in
[docs/rules.md](docs/rules.md).

---

## The skills

Each is a folder under [`skills/`](skills/) containing a single `SKILL.md`.

Three run for every product. The rest are gated on a property of the profile — `npm run plan`
shows which, for any profile.

**Orchestrators**

| Skill | Answers |
|---|---|
| `ship-without-me` | The user cannot correct me — what makes this run trustworthy? |
| `ship-with-me` | What can I determine alone, and what genuinely requires this person? |

**Deciding what to build at all**

| Skill | Answers |
|---|---|
| `product-profile` | What is true about *this* product that determines how it must be built? |
| `core-interaction-contract` | What observable sequence proves this works, and what proves each step? |
| `identity-access-decision` | Does this need to know who the user is, and what is the smallest boundary? |

**Design and frontend**

| Skill | Answers |
|---|---|
| `design-system-commit` | What must be identical across every screen to read as one product? |
| `layout-patterns` | What is the user *doing* on this screen? |
| `frontend-architecture` | For each piece of state — who owns it, who needs it, what changes? |
| `runtime-engine-state` | When a runtime holds the truth, what may the UI remember? |
| `continuous-media` | What does the user believe while media plays, and is it true? |
| `app-shell-composition` | What stays put between modules, and what may each module decide? |
| `landing-composition` | What claim does this page make, and what proves it? |

**The details most apps skip**

| Skill | Answers |
|---|---|
| `forms-and-validation` | What does it cost the user if this form loses their input? |
| `states-and-feedback` | What is this screen promising, and is the promise true? |
| `list-and-table` | What is the user trying to find, and how many rows are in the way? |
| `account-lifecycle` | How can a user lose access, change identity, or leave? |
| `onboarding-first-run` | What must a user do before this is worth coming back to? |
| `legal-and-consent` | What are you collecting, from whom, and what did they agree to? |

**Backend and data**

| Skill | Answers |
|---|---|
| `database-schema` | This data outlives the code — what must still be true in five years? |
| `backend-api-design` | Who is the *second* consumer, and what will they assume? |
| `tenant-auth-demo` | Who may see this row, and where is that enforced? |
| `vertical-business-os` | What does this operator do daily, and what record captures it? |
| `grounded-ai-feature` | What will the user do with this, and what does a wrong answer cost? |
| `payments-billing` | What happens to this money *after* the first successful charge? |
| `feed-and-social` | Who may reach whom, who decides, and what happens on abuse? |

**Launch and operate**

| Skill | Answers |
|---|---|
| `ship-ready-audit` | What does the world see before JavaScript runs? |
| `deployment-hardening` | What changes when a stranger depends on this? |
| `deploy-durability` | What differs between where it works and where it doesn't? |

**Situational**

| Skill | Answers |
|---|---|
| `initial-content-bootstrap` | Where does the first content come from, and why trust it? |
| `rescue-existing-project` | What is true about this codebase, versus what it claims? |
| `regional-commerce-stack` | What is non-negotiable here — by law, or by user reality? |
| `field-ops-mobile` | What can this user do, given the device, hands, light, and signal? |

---

## Why "derivation-first"

A skill that catalogues has not generalized. It tells an agent what exists, not how to
decide, and it collapses on the first case its author did not see.

```text
✗  "Here are eight hero variants. Pick one."

✓  "The hero visual is the evidence for the headline's claim.
    Ask where the value lives; the visual falls out of the answer."
```

Every skill here is held to one test: **would it produce the right answer for a case its
author never saw?** That requires a derivation over *properties of the situation*, never a
menu of solutions — categories run out, properties do not.

Every skill therefore carries:

1. **The generating question** — one sentence
2. **A derivation** — 2–4 questions whose answers produce the decision
3. **The common answers**, demoted to reference and explicitly overridable
4. **Micro-details**, each paired with the specific failure it prevents
5. **Verification** — what is automated, and what is honestly judgement
6. **A symptom → cause table** — because a rule with no cause cannot be correctly broken

Authoring rules: [`skills/AUTHORING.md`](skills/AUTHORING.md).

---

## Design principles

**Decide, don't dither.** Every choice has a default. An agent that asks you to pick a
shade of blue has failed.

**Verify, don't assert.** Choose evidence that exercises the actual claim. A command's exit
status alone does not prove a product is usable, secure, or complete.

**Rules don't need a model.** `ship detect` runs its implemented heuristics without a model.
Some questions require targeted tests or human judgement.

**Three modules, not six.** A focused v1 gets used. A sprawling one becomes six
half-finished screens.

**The user wins.** Override any default and it complies — says so once, then drops it.
No re-arguing, no quietly reverting mid-build.

**Descriptions are the only thing on the hot path.** Skill bodies load on demand;
descriptions do not. All are held under ~250 characters, which keeps the always-loaded
cost near 1,200 tokens instead of 2,500.

---

## Repository layout

```text
skills/               35 skill folders, one SKILL.md each
  registry.json       generated routing table — which property turns each skill on
  AUTHORING.md        the standard every skill is held to, enforced in CI
  <skill>/eval/       cases.jsonl — what the skill claims, made testable
cli/detect.mjs        the checker and command entry point, zero dependencies
commands/             slash commands — .md (Claude Code) + .toml (Gemini CLI)
scripts/              generators and validators, all run by `npm test`
docs/
  rules.md            every rule, what it catches, how to waive it (generated)
  portability.md      which hosts get what, and how to add another
  evaluation.md       how a skill's claim is measured
  generalization.md   why the core is 6 skills and the rest are gated
AGENTS.md             the portable ruleset — read automatically by a dozen agents
CONTEXT.md            shared vocabulary, so the skills cannot drift apart
schemas/              profile and first-value contract, as JSON Schema
.claude-plugin/       Claude Code plugin + marketplace manifests
.codex-plugin/  gemini-extension.json
.cursor/ .clinerules/ .kiro/ .windsurf/ .github/   per-host rule files, generated
```

Nothing in this repo is hand-copied. The per-host rule files are generated from
`AGENTS.md` and `docs/rules.md` from `cli/detect.mjs`, and CI fails if either drifted.

## Documentation

| Read this | When |
|---|---|
| [docs/rules.md](docs/rules.md) | a rule fired and you want to know why |
| [docs/portability.md](docs/portability.md) | your agent is not listed above |
| [docs/generalization.md](docs/generalization.md) | you want to know why a skill was or was not selected |
| [docs/evaluation.md](docs/evaluation.md) | you want to measure whether a skill works |
| [Detector fixture and FleetLedger example](docs/comparative-demo.md) | you want to run the examples and see what has been verified |
| [skills/AUTHORING.md](skills/AUTHORING.md) | you are writing or editing a skill |
| [CONTEXT.md](CONTEXT.md) | you are unsure which word this project uses |
| [CONTRIBUTING.md](CONTRIBUTING.md) | you are opening a pull request |
| [SECURITY.md](SECURITY.md) | you found a rule that fails open |
| [CHANGELOG.md](CHANGELOG.md) | you want to know what is not done yet |

## Contributing

New skills must pass the derivation test in [`skills/AUTHORING.md`](skills/AUTHORING.md).
A pull request adding a catalogue will be asked for the generating question first. See
[CONTRIBUTING.md](CONTRIBUTING.md).

---

## License

MIT — see [LICENSE](LICENSE).
