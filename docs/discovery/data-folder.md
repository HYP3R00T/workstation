# Your folder and the machine folder

Where Workstation keeps what it stores, decided with Rajesh on 2026-12-21. Before this, Core kept everything in `~/.workstation`: the conversations, the workspace record (projects, Athena's notes, the inbox) and the settings sat beside sign-ins and logs, so the folder that looked disposable held the owner's work. The split is now by whether a file goes with the owner or stays with this computer.

## The two folders

| Folder                                    | Holds                                                                                                                                           | Moves? | Git                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------- |
| Your folder, `~/Workstation` unless moved | the coordinator's files, projects, conversations' outputs, settings, setup notes, studios' data and the conversation store                      | Yes    | The owner's, if wanted |
| Machine folder, `~/.workstation`, fixed   | Sign-ins, the owner token, browser sessions, install IDs, the secrets and their key, settings for this computer only, search index, logs, usage | No     | Never                  |

Losing the machine folder costs sign-ins and logs, never work. The owner's folder can have any name and live anywhere: clone it as `my-brain` and point Workstation at it.

## Your folder

```text
<any name>/
  workstation.json     marks the folder: layout version, and the computers it has been used on
  .gitignore           written once by Core: state/, .build/ and scratch/
  coordinator/         persona.md, operating.md, notes.md, topics/  (see The coordinator's files)
  projects/<name>/     notes.md, lead.md, outputs, scratch/
  conversations/<name>/ outputs/, scratch/
  settings/            preferences.json, schedules.json, studios.json
  setup/               README.md: what a new computer needs; scripts/ for it
  studios/<id>/        each studio's own data
  state/               durable.sqlite: the live conversation store, never committed; core.lock
```

Core makes what is missing on every start and never overwrites a file that is there. It makes no commits: the owner decides what to track and when.

## Where it is

1. `WORKSTATION_DATA`, when set and not empty.
2. Otherwise the machine's setting, Preferences › General › Workstation folder (`workstation.folder`), kept in the machine folder's `core/preferences.json`. It cannot live in the folder it points to.
3. Otherwise `~/Workstation`.

A change takes effect when Core restarts. A Core using a machine folder other than `~/.workstation` (for example, a test or preview) defaults to `user/Workstation` inside it. Naming `~/.workstation` explicitly still uses the regular `~/Workstation` default. One Core per owner's folder: `state/core.lock` is held like the machine folder's lock.

## Settings that stay on one computer

A setting marked `local` in `packages/protocol/src/settings.ts` is kept in the machine folder; every other machine setting is kept in `settings/preferences.json`. Local today: the folder itself, and the terminal and editor Open in uses. The two files read as one store.

## A new computer

Each install has a random `core/computer-id` (not the `device-id` providers see). `workstation.json` lists the ones that have used the folder. When an install not on the list opens a folder that others have used, Athena's State says so until Core restarts, and her operating text tells her to read `setup/README.md`, check each item and ask the owner for the rest. Sign-ins are always the owner's to redo.

## Backing it up

Track the folder with git for everything but `state/`. Back up `state/durable.sqlite` as a snapshot: copy it while Core is stopped, or `sqlite3 state/durable.sqlite "VACUUM INTO 'backup.sqlite'"` while it runs. A snapshot opens only with the Pi Durable version that wrote it or a newer one, so note the Workstation commit beside it.

## Updates

Preferences › About shows whether the checkout's branch is behind its remote (Core asks every few hours with `git ls-remote`, and the status bar shows Update when it is), and **Update now** runs `apps/core/src/cli/update.ts` apart from Core (`mise run update` by hand). It fetches the remote branch, refuses when the checkout has commits of its own, then moves Core with `lifecycle/swap.ts`: a snapshot of the conversation store into `state/snapshots/`, a fast-forward, install and build, a graceful restart and a health check, and everything put back if Core is not healthy. Outcomes go to the machine folder's `core/updates.jsonl`; About shows the last one. Tests and previews (a machine folder of their own) never check on their own.

Not yet done: the workspace record (projects, sections, Athena's notes index, personalization) still lives inside `durable.sqlite`, with files mirroring parts of it. Moving it to files, so that losing the store loses history and not memory, is the next step.

Code: `apps/core/src/storage/home.ts`, `apps/core/src/preferences/store.ts`; tests in `home.test.ts`.
