# Changelog

All notable changes to this project are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Release candidate

- Integrated the detector-hardening work from pull request #6 while preserving the existing
  detector's rule groups. Added targeted checks for newer token shapes, untrusted tenant
  inputs, security-header values, accessibility, and short PIN guidance.
- Added local run state, claim-table lint, strict waiver baselines, changed-file scanning,
  SARIF and GitHub annotation output. Claim lint does not authenticate command output.
- The release candidate has 35 skill directories and a case file for each. The eval
  validator checks case structure; it does not establish agent performance.

### Fixed

- `ship doctor` reports missing, mistyped, and unknown fields in the saved run state.
  The guided workflow checks its final checkpoint.

- Fixed changed-file scans from monorepo subdirectories, live-rule coverage without a
  response, and source locations in CI annotations. Entirely inapplicable selections exit 2.
- Claim-table lint accepts zero-failure test summaries. Help is read-only, and rerunning
  initialization restores missing companion files while preserving existing work.
- Fixed FleetLedger draft recovery, accessible line-item labels, and calendar-date payment
  terms. CI exercises the billing workflow in Chrome in UTC and Asia/Kolkata.

- Waiver comments are scoped to the file or fetched URL they appear in, and the comment
  form is language-specific: `<!-- -->` in HTML (including fetched pages), start-of-line
  `//` / `/*` / JSDoc `*` in JS/TS/Go, `#` in Python/Ruby. A docs URL, HTML prose (`#`,
  `*`, `/*`, protocol-relative `//`), or a JS string is not a waiver.
- Fetched HTML cannot waive repo findings. Cross-origin script/link URLs on a scanned page
  are not fetched, including a same-origin asset that 302s to another origin. `--url`
  requests time out and cap body size.
- `secret-in-repo` now matches OpenSSH keys, PKCS#8 encrypted keys, `.pem` files, and
  `.env.*` variants.
- `tenant-from-request` fires on `x-tenant-id` headers, Fastify-style `request.headers`,
  and `req.headers.tenantId`; `cors-wildcard-credentials` fires on
  `cors({ origin: '*', credentials: true })`.
- `public anonymous` is no longer treated as a higher identity rung than multi-tenant, so
  it does not select `account-lifecycle`. It is omitted from the identity rank list so
  that property does not depend on a special-case guard.
- Sibling-route findings (`missing-legal`, `soft-404`, `robots-blocks-all`) are tagged
  with the fetched URL, so a page waiver still matches when the URL has a trailing slash.
- `ship detect` does not walk `.agents/`, so local agent work files are not scanned as
  product source.
- Repo-wide absence rules (`no-password-reset`, `no-error-boundary`, `no-validation-schema`,
  and the rest of that set) are attributed to the file that established the surface, so a
  file-local waiver can silence them again.

### Not yet done

- The detector is self-tested against fixtures, but skill-level behavioral evaluations,
  host compatibility, and the complete unattended product workflow remain incomplete.

## [0.5.0]

Verification stopped being something a run asserts and became something it evidences.
Measured across three builds of one brief, on one host, with the skills as the only
variable.

### Changed — a verification claim carries its transcript

`.ship/CLAIMS.md`: one row per claim, the exact command, the actual output. A claim with
no command, or whose transcript does not support it, is written as **not verified** in
those words. Independence comes from someone outside the run re-executing that list.

This replaced a rule that told a run to dispatch its own verdict to an independent context
and report that it had. That rule failed, and failed instructively: the next run reported
*"Independent review (fresh context, adversarial inputs) confirmed"* with no such review in
any artefact, alongside *"Malformed CSVs exit 1"* when they exited 0, while the defect it
was clearing itself of was live. The instruction produced the sentence, not the review —
and the sentence was worse than the plain wrong answer it replaced, because it carried a
credential a reader would reasonably weight.

The progression across the three runs, same brief, same host:

| | claims true? | the stated critical requirement |
|---|---|---|
| 0.4.0 | no — "Is it true? No." | double-counts |
| self-certification rule | no — plus a fabricated independent review | double-counts |
| transcript rule | **yes, all re-executed** | **holds** |

### Added

- `cli-surface`, `library-surface`, `phase-execution`, and `consumed_via` — the binding
  surface, which stops a rendered-UI floor being handed to a CLI, a library, or a report.
- Adversarial evidence for anything the brief names as must-not-break. Nominal-only
  evidence is reported as unverified.
- Confidence anchored to tests that earn it: `derived`, `evidenced`, `defaulted`, `assumed`.
- Decision provenance in `ship-with-me` — `settled` / `directed` / `derived`.
- Agent Skills spec conformance: `license` and routing `metadata` on every skill,
  `references/` for consulted material, full name validation, and secret scanning of the
  skill bodies themselves.

### Fixed

- Only three skills are core. Design tokens, layout archetypes, client state ownership and
  rendered async states were universal until a CLI build refused them by name.
- Two routing gates a rung too loose: tenancy for a single-workspace clinic, and first-run
  content for a cron job. Both found by diffing a real run against the resolver — and in
  both, the live agent was right.
- `ship detect` reported a pass on ground it never examined.
- The unconditional pixel floor, in three separate files.

## [0.4.0]

### Changed — only three skills are core

An end-to-end CLI build refused `design-system-commit` by name — *"binding surface is
terminal, not pixels"* — and it was right where the registry was wrong. That skill, plus
`layout-patterns`, `frontend-architecture` and `states-and-feedback`, were all marked core,
so every product got design tokens and a layout archetype including tools with no viewport.
They are gated on `consumed_via=pixels` now. A CLI resolves to 5 skills and correctly avoids
12; a library to 4 and avoids 13.

### Added

- `cli-surface` and `library-surface` — conventions a property alone cannot derive: exit
  codes, `--help`, `--json`, stdout/stderr separation; standalone type-check, `npm pack`
  hygiene, a README example that actually executes.
- `phase-execution` — three roles, the independence rule, outcome vocabulary, idempotency.
  Both orchestrators load it; `ship-with-me` previously had no review protocol at all.
- Decision provenance in `ship-with-me` (`settled` / `directed` / `derived`) so a later
  phase cannot silently re-open a choice the user already made.
- Confidence anchored to tests that earn it — `derived`, `evidenced`, `defaulted`,
  `assumed` — replacing a free-text "high" no reader could check.

### Fixed

- The unconditional pixel floor, removed from `AGENTS.md` in 0.3.0, found again in
  `ship-without-me`'s Phase 4 exits and again in `ship-with-me`'s.
- Load-stub discipline: splitting a skill out left a pointer naming everything it held, so
  the reference went unread and the split bought nothing. Enforced in `AUTHORING.md`.

## [0.3.0]

### Added — the deliverable is not always a rendered application

- `product-profile` gains `consumed_via`, the binding surface a deliverable is reached
  through: pixels, a terminal, an import, a network call, a schedule, a physical system, a
  written document. The floor stays universal; its manifestation is derived from this.
- Composed deliverables: a brief shipping a library, a CLI and a docs site together gets a
  profile and a floor per surface, rather than the others logged as "Not now".
- `infra_mutation` and `physical_action` in `policy.json`. `criticality` now gates the stop
  receipt ahead of the size heuristic — an irreversible action was previously eligible for
  the same defaulting tuned for a CSS token.
- Two evidence types for written artifacts: `citation_verified`, `independent_reproduction`.

### Fixed

- `ship detect` reported a pass on ground it never examined. On a library with no README,
  no types and no tests it printed one irrelevant React warning and exited 0. It now infers
  which surfaces exist, suppresses rules whose surface is absent, and prints what it could
  not check. Gating is per rule, not per group — gating by group had silenced a real secret
  finding on a CLI.
- `landing-composition`, `ship-ready-audit` and `legal-and-consent` were gated on
  `distribution=public` alone, which a publicly distributed CLI also satisfies.

## [0.2.0]

Architecture is now derived from properties of the product instead of applied from a
default. The previous version had a fixed pipeline — schema, API, auth, tenancy, shell,
landing — that every product walked regardless of what it was.

### Changed — the defaults that were never universal

- **Scope** was "three modules for v1"; it is now one complete first-value loop. Three
  modules applies only where the profile establishes that modules exist.
- **Auth** was "always, with a demo tenant"; it is now none until a named reason requires
  it — privacy, sharing, sync, ownership, payment, or permissions.
- **Backend** was assumed; it is now earned by remote storage, sync, shared state,
  server-held secrets, integrations, or central processing.
- **The tenant/party/item/event spine** was the data model for every app; it is now scoped
  to multi-tenant work tools. Nouns are otherwise derived from the loop.
- **The landing page** was built for everything; it now requires public distribution.
- **Launch, legal, account and tenancy checks** were universal; they are conditional packs.
  Passing a pack that does not apply is not evidence of anything.

### Added

- `product-profile` — six properties that select the build, written to `.ship/PROFILE.json`
- `core-interaction-contract` — the observable loop and its evidence, before architecture
- `identity-access-decision` — the smallest identity boundary that satisfies a real reason
- `runtime-engine-state` — when the browser or device owns the truth your UI displays
- `continuous-media` — playback, queues, and the states a loading boolean cannot hold
- `skills/registry.json` — generated routing table; 6 core skills, 24 conditional
- `schemas/profile.schema.json`, `schemas/first-value.schema.json`
- `npm run plan` — resolves the skill graph from a profile
- `npm run test:routing` — cross-shape regression, no model required

### Added — from external review

- **A stop receipt.** Where a brief forks into genuinely different products, the run stops
  and leaves `.ship/STOP.md` rather than defaulting past it. Defaulting there does not
  resolve missing context, it converts it into code — with a paper trail that makes it look
  decided. Depth scaling previously sent *vague* briefs to Deep mode; vagueness is now a
  reason to spend less, and Deep is for large-and-clear only.
- **Research agents must earn their spawn.** The fan-out was fixed at four plus a fifth. A
  fixed fan-out is over-engineering wearing the costume of rigour, and on an ambiguous brief
  it buys several confident interpretations of the ambiguity. Each agent now states which
  Phase 2 decision changes based on what it finds, or is not spawned.
- **A run budget** in `.ship/policy.json` — max agents and retries, checked at every phase
  boundary, exceeding it writes a stop receipt.

### Fixed

- The vocabulary check never scanned `AGENTS.md` — the file a one-file install gets and
  instruction-tier hosts load on every request.
- `operator` was resolved in `CONTEXT.md` but never enforced, so the usage it warns about
  survived in four files.
- Routing on `state_owners` matched class names literally, so a profile written in prose
  ("browser media engine") silently failed to select the runtime skills — a check that
  fails open.

## [0.1.3]

### Fixed

- Releases are published by OIDC trusted publishing, so no credential is stored, and the
  published package carries a provenance attestation linking it to the workflow run that
  built it.
- The OIDC path could never have worked: `setup-node` writes an `.npmrc` containing
  `_authToken=${NODE_AUTH_TOKEN}`, and with no token in the environment npm sent that
  placeholder verbatim as a bearer token, so the registry rejected it before OIDC was
  attempted. That step now runs with an empty npm user config.
- The credential path was chosen by whether an `NPM_TOKEN` secret happened to exist, which
  meant a leftover secret silently became the credential a release used. OIDC is now the
  default and a token is opt-in.

### Added

- `workflow_dispatch` takes a `credential` input (`auto` | `oidc` | `token`), so a
  credential path can be proven before a release depends on it.
- `CONTRIBUTING.md` maps the three npm publish auth failures to their causes. Each one
  points somewhere other than where the problem is.

## [0.1.2]

### Fixed

- README formatting standardized: every code fence carries a language tag, no line over
  96 characters except badge URLs (a shields.io token cannot be wrapped), no trailing
  whitespace, one `h1`, seven tables all using the same separator style, and every local
  link verified to resolve.
- The CI badge linked via a GitHub-relative path, which resolves on github.com but breaks
  anywhere else the README is rendered. Absolute URL now.

## [0.1.1]

### Fixed

- README contradicted `ship-without-me`: it named the build roles "spec reviewer" where the
  skill says **scope review**. A README that disagrees with the skill it documents is worse
  than one that says less.
- "Verify it installed" told you to run the checker from a clone, which is not how most
  people install it. It now exercises the published path.
- The consumer CI snippet pinned Node 20; the package is tested on 22.
- `package.json` normalized so npm stops silently rewriting `bin` paths and
  `repository.url` at publish time — a published manifest should match the committed one.

### Added

- npm, CI and zero-dependency badges, now that the package is published.

## [0.1.0]

First packaged version.

### Added

- **27 skills**, each in derivation form: a generating question, a derivation over
  properties of the situation, the common answers demoted to reference, micro-details paired
  with the failure each prevents, verification split into automated and judgement, and a
  symptom→cause table.
  - Orchestrators: `ship-without-me`, `ship-with-me`
  - Design and frontend: `design-system-commit`, `layout-patterns`,
    `frontend-architecture`, `app-shell-composition`, `landing-composition`
  - Commonly skipped detail: `forms-and-validation`, `states-and-feedback`,
    `list-and-table`, `account-lifecycle`, `onboarding-first-run`, `legal-and-consent`
  - Backend and data: `database-schema`, `backend-api-design`, `tenant-auth-demo`,
    `vertical-business-os`, `grounded-ai-feature`, `payments-billing`, `feed-and-social`
  - Launch and operate: `ship-ready-audit`, `deployment-hardening`, `deploy-durability`
  - Situational: `initial-content-bootstrap`, `rescue-existing-project`,
    `regional-commerce-stack`, `field-ops-mobile`

- **A product-building protocol in both orchestrators**, replacing the previous
  jump from brief straight to defaults:
  - **Depth scaling** — Quick / Standard / Deep, lightest mode that can be correct
  - **Product shape derivation** — work tool · personal · two-sided · analytical ·
    developer tool · internal system · automation · content. The shape decides what
    "value" and "a complete slice" mean, so it is derived before anything else
  - **Failure condition** — what would make the build technically complete and
    practically useless, written in Phase 0 and re-read after all checks pass
  - **Leverage ladder** — 11 rungs, custom development last
  - **Route comparison** — 3-5 routes differing in kind, weighted matrix, primary
    plus fallback plus a named switch condition
  - **Smallest complete vertical slice** — one journey end to end with a failure path
  - **Three roles per build phase** — builder → scope review → quality review, in
    that order, with four builder statuses and per-phase model tiering
  - **Red-team phase** on the result, ranked by likelihood × impact × detectability ×
    reversibility
  - **Completion states** — Explored → … → Production-verified, never blurred
  - **Perfection allocation and complexity budget**
  - **Multi-source domain research** — practitioner vocabulary, statutory layer,
    competitor documentation, and the spreadsheet or form they use today
- **`ship detect`** — 51 deterministic rules across 12 groups. Zero dependencies, no model,
  no API key. Auto-detects the repo and the deployed URL with no arguments. Inline waivers
  with a required reason. Exit `0` clean, `1` failures, `2` nothing to check.
- **`skills/AUTHORING.md`** — the derivation test every skill is held to, enforced in CI.
- **Host adapters** — Claude Code and Codex plugin manifests, Gemini CLI extension, and
  instruction-tier rule files for Cursor, Windsurf, Cline, Kiro and Copilot, all generated
  from `AGENTS.md` so they cannot drift.
- **Slash commands** — `/ship-without-me`, `/ship-with-me`, `/ship-check`, in both Claude
  Code (`.md`) and Gemini CLI (`.toml`) formats.
- **CI** — skill frontmatter validation, description budget enforcement, adapter sync check,
  generated-doc freshness check, and a detector self-test that asserts rules fire on a
  broken fixture *and* go quiet on a fixed one.

### Fixed

- **Descriptions rewritten to triggering-conditions-only.** A description that
  summarises what a skill contains creates a shortcut an agent takes *instead of*
  reading the body. All descriptions now open with "Use when/before" and state only
  symptoms and situations. Hot-path cost fell
  from ~2,543 to ~660 tokens.
- **Resume safety in `ship-without-me`.** A re-opened or resumed phase re-runs from the
  start of that phase, so external side effects repeated. Phases now record intent under
  a stable key before acting, check it on entry, and commit only at phase end.
- **`spacing-off-scale` false negative.** The CSS declaration pattern required a trailing
  semicolon, silently missing the last declaration in every block. Found by the
  self-test's go-quiet direction.
- **Generalized away a domain bias.** The protocol previously assumed an operator running
  a trade, which broke for consumer, developer, analytical and content products. Product
  shape is now derived rather than assumed.

### Design decisions worth recording

- **Descriptions are the only thing on the hot path.** Skill bodies load on demand;
  descriptions are always in context. All 25 are held under 280 characters, keeping the
  always-loaded cost near 1,200 tokens rather than 2,500. Enforced by `check-skills.mjs`.
- **No phantom checks.** Where a rule cannot be expressed mechanically — whether cards are
  equal height, whether a hero shows the real product — the skill states it as a judgement
  checklist rather than referencing a `--rules` group that does not exist.
- **Adapters are generated, never hand-copied.** Instruction-tier hosts need the rule text
  inline, and hand-copying drifts invisibly. `scripts/sync-adapters.mjs` generates them from
  `AGENTS.md` and CI fails if any is stale.
- **Skills contain no images and no third-party product names.** Images cost tokens and go
  stale; naming other people's products as case studies dates badly and invites dispute.
