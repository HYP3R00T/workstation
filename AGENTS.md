# Agent instructions

Workstation is Rajesh's own workspace, and it is developed by agents working with him. Read [Development](docs/development.md) for setup, tasks and checks, and the [design index](docs/designs/SITEMAP.md) for why things are the way they are. Keep agent instructions in this file; do not add a `CLAUDE.md`.

## How Rajesh develops Workstation

- `main` stays clean in `~/Projects/workstation`. Never edit, commit or switch branches there.
- Development happens in a separate worktree, `~/Projects/workstation-dev`, on the branch `dev`. Create it from `main` when it is missing (`git worktree add ../workstation-dev -b dev main`). It stays between merges and catches up with `main` before each worker's turn.
- Build one increment at a time. After each one, tell him what changed and how to try it in the isolated dev instance, then wait for his feedback.
- Commit only when he says so, in focused Conventional Commits. Never push without his word.
- He decides when `dev` becomes a pull request into `main` and when it merges. Prefer small, frequent pull requests.
- All packages share one version and are released together.
- Test against a second Core, never his running one. Second Cores come only from `node scripts/preview.ts start` (a copy of his data, without sign-ins when an agent starts it; `--empty` for an empty home on the stub model, for drills) and stop only with `node scripts/preview.ts stop` (with the same `--empty`), which stops the one it started by its recorded PID. Never stop a process by name or pattern.
- Data made while developing is dummy data: wipe it without making backups.
- When he asks to upgrade pi, follow [Upgrading pi](docs/pi-upgrades.md): it ends with recommending the new features that would help, and building the ones he says yes to.
- Ask him one decision at a time, and only for choices that are really his.

## Working on Workstation from inside Workstation

Workstation develops itself: Athena makes fixes in the dev worktree herself and hands bigger changes to the Workstation project's coordinator, whose workers build them there one at a time, and `admin_merge` brings committed work on `dev` into `main` through a pull request (GitHub's `main` is protected), pulls the merged `main` into his checkout and restarts Core on it.

- Work only in the dev worktree, never in the checkout running Workstation. The Workstation project has Dev worktree on, so its workers are given that worktree.
- Commit finished work on `dev` without waiting for a separate word from him: `dev` is where changes wait, and merging into `main` is the step that needs his request. `main` changes only through a merged pull request, followed by `git pull` in his checkout; `admin_merge` does both. Never push otherwise.
- His word reaches you as Core's quote of his message, a system notice with `id="owner-request-reference"`. It is his own word for what it says: when it asks for a commit or a merge, do that without asking him again.
- Test in a second Core from `scripts/preview.ts` as above (`admin_dev` runs the same preview), and stop it with `preview.ts stop` when done.
- Never restart his running Core yourself. `mise run restart` targets the Core that `WORKSTATION_HOME` names (his by default), not the current worktree. The merge restarts it gracefully, after running turns finish.
