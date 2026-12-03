# Adapter Capability Matrix (release candidate)

`Ship-without-me` stays zero-dependency by pairing a single canonical skill/CLI core with thin adapter files synced per coding harness.

The matrix describes intended integration, not independently verified support across host
versions. Only the generated file synchronization is checked by the local test suite.

| Harness | Adapter Path | Slash Commands | On-Demand Skills | Always-Loaded Budget | CLI (`ship detect`) | Process Harness Pairing |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | `.claude-plugin/` + `commands/*.md` | Native (`/ship-without-me`, `/ship-with-me`, `/ship-check`) | Native (`SKILL.md` + `references/*.md`) | `< 1,200` tokens | Native Bash | Defers to Claude Code plan mode / Superpowers if loaded |
| **Codex** | `.codex-plugin/` + `AGENTS.md` | Prompt / skill trigger | Native (`skills/`) | `< 1,200` tokens (`AGENTS.md`) | Native Shell | Defers to host harness |
| **Gemini CLI** | `gemini-extension.json` + `commands/*.toml` | Native (`/ship-without-me`, `/ship-with-me`, `/ship-check`) | Native (`skills/`) | `< 1,200` tokens | Native Shell | Defers to host harness |
| **Cursor** | `.cursor/rules/` + `AGENTS.md` | Rule / `@` mention | Reference-loaded | `< 1,200` tokens (`AGENTS.md`) | Integrated Terminal | Defers to Cursor Agent |
| **Windsurf** | `.windsurf/rules/` + `AGENTS.md` | Rule trigger | Reference-loaded | `< 1,200` tokens (`AGENTS.md`) | Integrated Terminal | Defers to Cascade |
| **Cline** | `.clinerules/` + `AGENTS.md` | Rule trigger | Reference-loaded | `< 1,200` tokens (`AGENTS.md`) | Integrated Terminal | Defers to Cline |
| **Kiro** | `.kiro/steering/` + `AGENTS.md` | Steering file | Reference-loaded | `< 1,200` tokens (`AGENTS.md`) | Integrated Terminal | Defers to Kiro spec mode |

## Sync Invariant
After editing `AGENTS.md`, run `npm run sync`, then run `npm test` and review the generated diff.
