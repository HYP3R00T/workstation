# Agent instructions

Workstation is Rajesh's own workspace, and it is developed by agents working with him. Read [Development](docs/development.md) for setup, tasks and checks, and the [design index](docs/designs/SITEMAP.md) for why things are the way they are. Keep agent instructions in this file; do not add a `CLAUDE.md`.

## How Rajesh develops Workstation

- Development happens in `~/Projects/workstation`, on the branch `dev`. Others may be working there too: stage only your own files, by name, and never switch its branch.
- The Workstation he uses is an installed app in `~/.workstation/app`, which only an update changes. Never write there. `workstation` is its command; Workstation Dev (`mise run dev`) runs this folder's code live beside it, at <http://dev.localhost:5174>, with all its data in `~/.workstation-dev`, which may be deleted at any time.
- Build one increment at a time. After each one, tell him what changed and how to try it in Workstation Dev, then wait for his feedback.
- Never answer a card for him, by any way: no agent and no coding session gives his yes, not by a click, a key, a script or a request to Core, also when his wish seems clear. Ask him, and wait.
- Commit only when he says so, in focused Conventional Commits. Never push without his word.
- He decides when `dev` becomes a pull request into `main` and when it merges. Prefer small, frequent pull requests.
- All packages share one version and are released together. A merge into `main` publishes a dev version by itself, such as `0.2.0-dev.5` ([Releases and updates](docs/designs/releases.md)); a stable release only on his yes, on the card of `admin_release`. Never write a version number, tag or release by hand.
- Test against a second Core, never his running one. Second Cores come only from [Workstation Dev](docs/development.md#workstation-dev), which he may have open, so say so before you move it to another checkout or reset it, and from `node scripts/preview.ts start` (a copy of his data, without sign-ins when an agent starts it; `--empty` for an empty home on the stub model, for drills) and stop only with `node scripts/preview.ts stop` (with the same `--empty`), which stops the one it started by its recorded PID. Never stop a process by name or pattern.
- Data made while developing is dummy data: wipe it without making backups.
- When he asks to upgrade pi, follow [Upgrading pi](docs/pi-upgrades.md): it ends with recommending the new features that would help, and building the ones he says yes to.
- Ask him one decision at a time, and only for choices that are really his.

## Working on Workstation from inside Workstation

Workstation develops itself: Athena makes fixes herself and hands bigger changes to the Workstation project's coordinator, whose workers build them one at a time.

- Commit finished work on `dev` without waiting for a separate word from him: `dev` is where changes wait. Two steps after that are his.
- To bring finished work in, ask with `admin_merge` (now, `update: true`): his yes on its one card merges `dev` into `main` and moves the installed app to it. Once the installed app came from GitHub, leave `update` out: GitHub makes a dev version of the merge, and Workstation offers it to him. Core starts a turn for you when it has ended.
- An update alone moves the installed app to a finished commit. Ask with `admin_dev` (update): he says yes on its card.
- Work he should live with before it is finished is a trial: commit it on a branch and ask him to run `workstation try <branch>`. Only he can start, keep or leave one.
- A merge alone brings `dev` into `main` through a pull request (GitHub's `main` is protected) with `admin_merge`, on his request. It changes nothing he runs. Never push otherwise.
- His word reaches you as Core's quote of his message, a system notice with `id="owner-request-reference"`. It is his own word for what it says: when it asks for a commit or a merge, do that without asking him again.
- Test in a second Core from `scripts/preview.ts` as above (`admin_dev` runs the same one with `core: true`; for a change to the web app alone, its preview is the changed page on his own conversations), and stop it with `preview.ts stop` when done.
- Never stop, restart or update his running Core yourself. An update restarts it gracefully, after running turns finish.
