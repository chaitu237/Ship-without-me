# Portability

ship is a skill distribution, not a framework. The skills in `skills/` hold the
behaviour; everything host-specific is a thin adapter pointing back at them.

## Four tiers

| Tier | What the host gets | How |
|---|---|---|
| **Plugin** | Skills, slash commands, hooks | native plugin manifest |
| **Instruction** | The ruleset and checklists, no slash commands | `AGENTS.md` at the repo root |
| **CLI** | Static and URL smoke checks | `npx ship-without-me detect` — no agent at all |
| **Manual** | Everything | read `skills/*/SKILL.md` directly |

## Hosts

| Host | Tier | Files |
|---|---|---|
| Claude Code | Plugin | `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `commands/*.md`, `skills/` |
| Codex | Plugin | `.codex-plugin/plugin.json`, `skills/` |
| Gemini CLI | Plugin | `gemini-extension.json` (points `contextFileName` at `AGENTS.md`), `commands/*.toml`, `skills/` |
| Grok CLI | Plugin | `AGENTS.md` read automatically; symlink `skills/*` into `.grok/skills/` for project scope |
| GitHub Copilot | Instruction | `.github/copilot-instructions.md` |
| Cursor | Instruction | `.cursor/rules/ship.mdc` |
| Windsurf | Instruction | `.windsurf/rules/ship.md` |
| Cline | Instruction | `.clinerules/ship.md` |
| Kiro | Instruction | `.kiro/steering/ship.md` |
| Zed · Amp · Jules · Junie · Antigravity | Instruction | `AGENTS.md` from the repo root |
| Any CI, any repo | CLI | `npx ship-without-me detect` |

## Installing into a host that reads `.grok/skills/`

Grok CLI loads `AGENTS.md` from the working directory with no configuration, and discovers
skills from `~/.grok/skills/` (user scope) or `.grok/skills/` (project scope). Project scope
is the better target: it keeps one checkout's skills out of every other project.

```bash
npm i ship-without-me
mkdir -p .grok/skills
for s in node_modules/ship-without-me/skills/*/; do
  ln -s "$PWD/$s" ".grok/skills/$(basename "$s")"
done
```

Symlinks rather than copies, so `npm update` moves the skills with the package. Confirm with
`grok inspect` — it lists every skill it found and the scope it came from.

Headless runs need `--always-approve`. Grok's `--permission-mode acceptEdits` does not
approve tool execution in a non-interactive run, so the agent announces its plan and exits
without writing anything, exit code 0. A green exit is not evidence a headless run did work.

## `AGENTS.md` is the highest-leverage file here

A dozen agents read `AGENTS.md` from the repository root with **zero configuration**. It is
the single file to keep correct, and every instruction-tier adapter is kept aligned to it
rather than diverging.

Copying `AGENTS.md` into a project supplies the lightweight instruction layer. The full
skills and detailed guidance require installing or cloning this repository as well.

## The adapter rule

**Keep adapters thin.**

- Host supports skills → point it at `skills/`. Do not copy skill content.
- Host supports hooks → point it at `hooks/`.
- Host supports only one instruction file → keep that file's text aligned to `AGENTS.md`.

An adapter that contains its own copy of the rules will drift, and the drift is invisible
until two hosts behave differently on the same repo.

## Why the CLI tier matters

Skills do not port. **Binaries do.**

An agent that cannot load a `SKILL.md` — or a CI pipeline with no agent at all — can still
shell out to `ship detect` and run the same available checks. The checker has zero runtime
dependencies; URL scans also make network requests. Its rules are heuristics, and host and
platform compatibility must still be tested.

## Adding a host

1. Find out which tier it supports.
2. Add the thinnest adapter that reaches that tier.
3. Add a row to the table above, with the tier and the files.
4. If it is instruction-tier, verify the text matches `AGENTS.md`.
