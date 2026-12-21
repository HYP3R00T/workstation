# Project knowledge and the Elephant Goldfish model

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

What belongs in the project, what is derived from code, what is enforced by tooling, and what is genuinely personal. It informs the [memory layer](memory-and-agent-handoff.md) by showing what that layer should leave out.

Sources read 2026-12-09: egm.dev (landing, guide, skills, workflow, bootstrap, drift-report, lite), the google/elephant-goldfish-model repo pages (README view, AGENTS.md, docs/faq.md, docs/designs/architecture.md), and `~/Projects/repotainer` read-only. Claims marked **(unverified)** were not confirmed from a source. The web pages were fetched through a summarising tool, so wording is paraphrased; the architecture doc is the most complete source.

> **Note, 2026-12-09:** this doc's split (project knowledge in repo docs, code as truth, hooks, `AGENTS.md`) is the base of [Memory approach](memory-approach.md). What it calls "genuinely personal" is the narrow remaining need. The new doc leans toward meeting it with conversation search plus a small hand-written file, not a maintained layer. The wording "what a memory layer should leave out" still holds; whether there is a maintained layer at all is the open point.

## What EGM is, and what it is not

EGM (Elephant Goldfish Model, Google, Apache 2.0, "not an officially supported Google product") is a **design and review workflow for AI-assisted software work**, shipped as a plugin of slash-command skills. It is not a memory system and does not prescribe a general project-knowledge store. That matters: the idea that "project knowledge lives in docs in git" is Repotainer's own practice built on EGM's outputs, not something EGM spells out.

Roles:

- **Elephant**: the drafting agent that holds project context, interviews the human and drafts the spec.
- **Goldfish**: reviewer subagents with a fresh context. They read only the document and permitted material (including source), never the conversation that produced it.
- **Human**: makes the architectural decisions, checks findings, approves before implementation.

Problems it targets (architecture doc): hallucination cascades from one thread that designs and codes, agents coding before thinking, long specs dumped in chat, and documentation drift.

## What it prescribes

| Piece                    | What it says                                                                                                                                                                              | Source                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Lifecycle                | Brainstorm, draft, isolated review, human resolve, implement, then periodic drift check                                                                                                   | architecture.md               |
| Brainstorm output        | `concepts_brief.md`                                                                                                                                                                       | README view, architecture.md  |
| Design doc               | `docs/designs/<feature>.md`; high-level architecture separated from the detailed implementation plan. Goals and Non-Goals required for feature proposals                                  | architecture.md, AGENTS.md    |
| Implementation checklist | Files to create or change, planned changes, how to verify. Lite uses `egm_lite_checklist.md`                                                                                              | architecture.md, egm.dev lite |
| Colocated docs           | `/egm-bootstrap` writes a `README.md` per directory: what the code provides, rules it keeps, side effects. Parents summarise children. A different name such as `EGM.md` can be chosen    | egm.dev bootstrap             |
| Drift report             | `/egm-drift-report` compares docs in a folder with current code and writes a dated report listing missing, incomplete or differing parts; "No drift detected" otherwise. Suggested weekly | egm.dev, architecture.md      |
| Document standards       | Versioned rubrics in `resources/document_standards/`; reviewer personas in `agents/`                                                                                                      | architecture.md               |
| Agent rules              | The EGM repo's own `AGENTS.md` covers contributor rules (no autonomous PRs, PR template, design doc before implementation PR). It is not a template for user projects                     | AGENTS.md fetch               |
| UX rule                  | Long output goes to files or artifacts, not chat                                                                                                                                          | architecture.md               |

Not prescribed, as far as the pages I could read show: an ADR or decision-record format, a status vocabulary for docs, a rule for which source wins when docs and code disagree (drift report implies code is the reference but never says so), or a doc retirement process. The review sections and statuses in Repotainer are that project's own additions **(unverified whether EGM's skills template them)**. The egm-draft, egm-review and egm-resolve skill pages and the repo's SKILL.md files were not read, so details there are open.

## Repotainer: how it applies EGM

Facts from the files on disk.

**Agent-facing entry points.** Only `AGENTS.md` exists at the root (no `CLAUDE.md`). It is short (about 1.9 KB) and does three things:

- Routes by relevance: read `docs/development.md`, use `docs/designs/SITEMAP.md` to pick designs, "Do not load the entire documentation tree."
- Sets boundaries: verify docs against source and surface disagreements ("current behavior is not automatically the intended design"); keep proposed, accepted, implemented and verified apart ("A suggestion is not approval"); never commit or push without an explicit request; stay inside the authorised task; do not inspect secrets.
- Sets completion: update affected docs alongside the change without a reminder, run the documented checks, report actual results and remaining uncertainty.

**Docs layout.** `README.md` (product intro), `docs/development.md` (shared practices, tooling, checks), `docs/designs/` with 12 feature designs plus `SITEMAP.md`. Ownership is explicit: the README introduces, the dev guide owns practices, AGENTS owns agent permissions and reading routes, designs own architecture and decisions. "Keep one authoritative home for each fact."

**Design index.** `SITEMAP.md` is a table: design, updated date, components, review status, implementation state. Approval, implementation and verification are tracked as separate states.

**Design shape** (seen in `cli-dry-run.md` and `remove-zensical.md`): header block (author, date, review status, implementation state), Overview, The problem, Goals, Non-goals, user journeys, Technical plan, Alternatives considered (with who rejected or deferred each and why), Detailed implementation plan (steps marked "historical" once done), Verification plan, Review results and resolution, Implementation verification (assessed commit, what was and was not run), Drafting context, and the line "Drafted with EGM."

**Decisions.** Per `development.md`: "Put significant choices in their owning design... No separate ADR collection... is required." Superseded designs stay at stable paths with the replacement marked. Rationale is not to be invented. Verification evidence stays with its design and names the revision it assessed, so it is not inherited by later changes.

**Hard enforcement (hooks and CI).**

- `.pre-commit-config.yaml` run by prek, installing `pre-commit` and `commit-msg` hooks. Includes file sanity checks, private-key detection, whitespace, `uv lock --check`, uv export, ruff check and format, ty, rumdl (Markdown), shellcheck.
- **Conventional commits are enforced by the commitizen hook at the `commit-msg` stage**, so a bad message fails the commit. I did not read the commitizen config, so the exact ruleset is **(unverified)**.
- `scripts/enter_project.sh`, run by a mise `enter` hook, installs commitizen and the git hooks idempotently. Hooks therefore install themselves when entering the project, but the dev guide notes this is not proof they ran on a given machine.
- CI (`.github/workflows/ci.yml`) runs prek over all files on pull requests to `main`. It does not run the unit tests, and the dev guide says so.
- Honest gaps the docs themselves record: gitleaks is installed but not wired to a hook or CI; no link checker exists, so link validity is a manual step.
- Small oddity: CI passes `--skip no-commit-to-branch`, but no such hook appears in the config **(unverified, may be leftover)**.

**Agent-facing extras.** `.github/PULL_REQUEST_TEMPLATE.md`, `CODEOWNERS`, issue templates. No agent skills, memory folders or journals in the repository. The dev guide rules out "a durable agent service, journals, parallel status reports, or transcripts" in favour of file-based context.

## How this answers the three-way split

| Kind of knowledge                                                                                   | Where it lives                                                           | Mechanism                                                                         | Evidence                                                         |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Designs, reasons, alternatives, implementation plans, review outcomes, verification records         | In the repo, `docs/designs/`, versioned with the code                    | Agent reads via the index in AGENTS.md; updates it in the same change             | Repotainer                                                       |
| What the code does now: interfaces, invariants, file inventory, behaviour                           | The source itself; optionally colocated READMEs                          | Read the code; EGM bootstrap and drift report regenerate or check docs against it | EGM; AGENTS.md "verify documentation against the current source" |
| Rules that can be checked mechanically (commit format, formatting, lint, types, secrets, lockfiles) | Hooks and CI, not prose                                                  | Commit fails if broken; the agent learns from the failure                         | Repotainer hooks                                                 |
| Rules the agent must follow but a tool cannot check; shared by everyone who contributes             | `AGENTS.md` (or `CLAUDE.md`), short, with reading routes                 | Loaded each session                                                               | Repotainer AGENTS.md                                             |
| Tooling setup, commands, checks                                                                     | A dev guide in the repo and config files (`mise.toml`, `pyproject.toml`) | Config owns exact values; docs point at it                                        | development.md                                                   |
| The owner's personal preferences, ideas, thoughts, cross-project decisions                          | Nowhere in the repo; needs a separate store                              | Memory layer                                                                      | See below                                                        |

Principles worth keeping:

1. **One authoritative home per fact.** Duplication is the main source of drift.
2. **Code beats prose for current behaviour; docs beat code for intent.** Repotainer says when they disagree, surface it, because current behaviour is not automatically the intent.
3. **Prefer enforcement over instruction.** If a tool can fail the commit, do not spend instructions on it.
4. **Status words are separate.** Proposed, accepted, implemented, verified are different claims and are tracked apart.
5. **Persistence is not accuracy.** The dev guide says as much, and drift reporting exists because of it.

## What a Workstation memory layer should leave out

- **Per-project designs, rationale, alternatives, plans.** They belong in each project's git docs. The memory layer should at most hold a pointer ("this project keeps designs under `docs/designs/`, index at SITEMAP.md").
- **Facts recoverable from source**: file layout, APIs, current behaviour, dependency versions, commands. Memory copies go stale; the handoff doc already prefers the work as source of truth.
- **Rules a hook or CI can enforce.** Record that the hook exists, not the rule text.
- **Shared contributor rules.** They go in the project's `AGENTS.md`, so every agent and human sees them. Workstation can render or point to it per vendor, but should not own it.
- **Session transcripts and parallel status journals.** Repotainer deliberately avoids them. The handoff packet should be built from repo state plus a small set of host-recorded checkpoints, not a transcript archive.
- **Tooling setup.** It lives in configuration and the dev guide.

## What remains genuinely personal

Things no repository holds, from Rajesh's description and the above:

- Personal preferences that are not project policy, such as working style, tone, "brainstorm before code", "no commits unless asked", naming taste, tool taste. A preference stays personal until Rajesh decides it applies to everyone on a project, at which point it **moves** into that project's `AGENTS.md`, or becomes a hook if it can be enforced.
- Decisions that span projects or are not about one codebase: which stack, vendor and subscription choices, how the workstation itself is set up.
- Ideas, half-formed thoughts, and open threads that are not yet a design. EGM's `concepts_brief.md` is the project-level analogue; personal ones precede any project.
- Pointers: which projects exist, where they live, which docs index each uses, and current priorities across them.
- Handoff checkpoints for in-flight work, which are short-lived and derived, not durable memory.

A useful rule of thumb for the layer: **promote, don't duplicate.** An item starts personal, and moves to a repo doc, `AGENTS.md`, or a hook once it is shared or enforceable, then is deleted from memory.

## Cautions

- EGM leans heavy: five-stage review with nine reviewers for a documentation-tooling change (`remove-zensical.md`). For Workstation, most of its value is the structure (index, status separation, one home per fact, drift checks), not the full ceremony. `/egm-lite` is the light track.
- EGM's Goldfish review needs subagents with fresh contexts, and stops if the agent cannot create them. That matters if Workstation hands tasks to vendor CLIs that cannot.
- Whether `AGENTS.md` alone is enough across vendors is open; the handoff doc already notes each vendor reads its own file.

## Open

- Read the egm-draft, egm-review, egm-resolve SKILL.md files to confirm what they write, and whether the doc template and status vocabulary seen in Repotainer come from EGM.
- Read the commitizen configuration and Repotainer's git history to confirm what the commit hook enforces in practice.
- Decide whether Workstation's own `docs/discovery` should adopt the status split (proposed, accepted, implemented, verified) now or only when designs begin.
