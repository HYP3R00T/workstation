# Agent instructions

Workstation is Rajesh's own workspace, and it is developed by agents working with him. Read [Development](docs/develop/development.md) for setup, tasks and checks, and [the documentation's own page](docs/README.md) for what is where in `docs`. The [code map](docs/develop/code-map.md) tells where to look for what in the code. Keep agent instructions in this file; do not add a `CLAUDE.md`.

`docs` is one set of pages for people and agents, and the website shows it. Its folders `start`, `use`, `build`, `look-up` and `develop` say how things work now: go by them, and change them in the same commit as the code. `docs/designs` is background, not shown on the website: plans and reasons, which may be ahead of the code or behind it. When a design is built, say what it does in the other folders in the same change.

## How Rajesh develops Workstation

- All development happens in one folder, `~/Projects/workstation`, on the branch `dev`. Do not create other worktrees or copies for it. `main` holds only merged work: never commit to it directly.
- Start work by making `dev` from an up-to-date `main` when there is no `dev`, and take uncommitted changes in the folder along. When `dev` exists, continue on it. Others may be working there too: stage only your own files, by name, and do not switch the branch or delete `dev` while someone else's work is on it.
- The Workstation he uses is an installed app in `~/.workstation/app`, which only an update changes. Never write there. `workstation` is its command; Workstation Dev (`mise run dev:web`) runs this folder's code live beside it, at <http://dev.localhost:5174>, with all its data in `~/.workstation-dev`, which may be deleted at any time.
- A change that someone who uses Workstation would notice gets a note in the same commit: `pnpm changeset --minor|--patch workstation -m "..."`, in plain words, what they can do now or no longer run into. It becomes the changelog. A change that breaks something is `minor` too: `major` would make 1.0.0. Clean-ups get none ([Notes](docs/develop/releases.md#notes)).
- Commit finished work on `dev` without asking, in focused Conventional Commits. The repository is public.
- Never write private data into a file or a commit message: no real address, device, network or account name, home folder or email of his or anyone's, also not as an example in a test. Make one up. The hooks refuse the kinds they know ([Private data](docs/develop/development.md#private-data)). They do not know the bare names of devices, networks and people, so look for those yourself before a push. Never go past a hook with `--no-verify`, and never allow a real value in `.gitleaks.toml`.
- When a change has something to see or try, tell him what changed and how to try it in Workstation Dev, then wait for his feedback. His yes covers everything up to the dev release. Small fixes with nothing to see need no yes.
- Then finish without asking again: `git fetch --tags origin`, merge `origin/main` into `dev`, turn its notes into a version with `node apps/core/src/cli/raise-version.ts`, push `dev`, open a pull request into `main`, wait for its checks, and merge it with a merge commit. Never squash, never force-push, and never merge with failing checks. Afterwards, delete `dev` here and on GitHub, and leave the folder on an up-to-date `main`. Prefer small, frequent pull requests.
- All packages share one version and are released together. A merge into `main` with new notes publishes the dev version that the packages say, such as `0.2.0-dev.16` ([Releases and updates](docs/develop/releases.md)), and Workstation offers it to him. Only that command changes a version number; never write one, a tag or a release by hand.
- Ask him first, every time, before: a stable release (on the card of `admin_dev`, release, after he has read its [changelog](docs/develop/releases.md#a-stable-version)), deleting his data, or giving agents more access.
- Never answer a card for him, by any way: no agent and no coding session gives his yes, not by a click, a key, a script or a request to Core, also when his wish seems clear. Ask him, and wait.
- Run only the tests that a change can break: those beside the code. The whole suite runs on GitHub, on the pull request; run here besides only what GitHub cannot, when that code changed. A heavy run on his computer is held to limits, and refused while the computer is busy or another one runs: then wait or run fewer files, and never set `WORKSTATION_TESTS_ANYWAY`, which is his. The commands are in [Tests](docs/develop/development.md#tests).
- Test against a second Core, never his running one: [Workstation Dev](docs/develop/development.md#workstation-dev), which he may have open, so say so before you stop it or delete its data. For a drill on an empty home, start [a Core of your own](docs/develop/development.md#second-cores). Never stop a process by name or pattern.
- Data made while developing, in Workstation Dev and other second Cores, is dummy data: wipe it without making backups.
- When he asks to upgrade pi, follow [Upgrading pi](docs/develop/pi-upgrades.md): it ends with recommending the new features that would help, and building the ones he says yes to.
- Ask him one decision at a time, and only for choices that are really his.

## Working on Workstation from inside Workstation

Workstation develops itself: Athena makes fixes herself and hands bigger changes to the Workstation project's coordinator, whose workers build them one at a time. The rules above apply here too, with these differences:

- To bring finished work in, use `admin_dev` with merge. It shows him one card, and his yes on it merges `dev` into `main` through a pull request. Leave `update` out: GitHub makes a dev version of the merge, and Workstation offers it to him. Core starts a turn for you when it has ended.
- His word reaches you as Core's quote of his message, a system notice with `id="owner-request-reference"`. It is his own word for what it says: when it asks for a commit or a merge, do that without asking him again.
- Try changes in Workstation Dev as above. Athena starts it with `admin_dev`, looks at it with the `browser` tool at <http://dev.localhost:5174>, and gives him that address. Workers look at the same one, and run a Core of their own when a drill needs it.
- Never stop, restart or update his running Core yourself. He updates it from the app, and an update restarts it gracefully, after running turns finish.
