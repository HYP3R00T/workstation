# Agent instructions

Workstation is Rajesh's own workspace, and it is developed by agents working with him. Read [Development](docs/development.md) for setup, tasks and checks, and the [design index](docs/designs/SITEMAP.md) for why things are the way they are. Keep agent instructions in this file; do not add a `CLAUDE.md`.

## How Rajesh develops Workstation

- `main` stays clean in `~/Projects/workstation`. Never edit, commit or switch branches there.
- Development happens in a separate worktree, `~/Projects/workstation-dev`, on the branch `dev`. Create it from `main` when work starts (`git worktree add ../workstation-dev -b dev main`) and remove it once `dev` is merged.
- Build one increment at a time. After each one, tell him what changed and how to try it, usually `mise run restart`, then wait for his feedback.
- Commit only when he says so, in focused Conventional Commits. Never push without his word.
- He decides when `dev` becomes a pull request into `main` and when it merges. Prefer small, frequent pull requests.
- All packages share one version and are released together.
- Test against a second Core with its own data folder and ports (`WORKSTATION_HOME`, `WORKSTATION_CORE_PORT`, `WORKSTATION_WEB_PORT`), never his running one, and stop it when done.
- Data made while developing is dummy data: wipe it without making backups.
- Ask him one decision at a time, and only for choices that are really his.

## Working on Workstation from inside Workstation

Do not change Workstation's own code from a conversation running on it yet. A Core restart ends the running turn, and the separate dev copy with its own data and port is not built yet. Until it is, Workstation's own development happens outside it, in the dev worktree.
