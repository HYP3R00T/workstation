# Data and settings

## Two folders

What Workstation keeps is split by whether it goes with the owner or stays with this computer. The code is `apps/core/src/storage/home.ts`.

| Folder                                       | Holds                                                                                                                         | Moves |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----- |
| Owner's folder, `~/Workstation` unless moved | Athena's files, projects, what conversations made, settings, studios, the conversation store                                  | Yes   |
| Machine folder, `~/.workstation`             | Sign-ins, the owner token, browser sessions, secrets and their key, settings for this computer, the search index, the file for search by meaning (`models/`), logs, usage, backups, output of background commands, copies of files agents changed (`restore/`) | No    |

Losing the machine folder costs sign-ins and logs, never work. Everything is readable by the owner only.

```text
~/Workstation/
  workstation.json      marks the folder and the computers it was used on
  coordinator/          persona.md, operating.md, notes.md, topics/
  projects/<name>/      notes.md, lead.md, outputs, scratch/
  conversations/<name>/ outputs/, scratch/, attachments/
  settings/             preferences.json, schedules.json, studios.json, prompts/<name>.md
  setup/                what a new computer needs
  studio/<id>/          each studio's code
  skills/<name>/        skills for every project
  agents/<name>.md      personas for every project
  hooks/<name>.md       hooks for every project
  tools/<name>.md       tools for every project
  mcp/<name>.json       MCP servers for every project
  widgets/<name>.html   widgets, Workstation's own too; their data beside them
  data/<id>/            what each studio keeps; not for git
  state/                durable.sqlite, the conversation store; not for git
```

Core makes what is missing and never replaces a file that is there, but for its own widgets that nobody changed ([Widgets](widgets.md#workstations-own)). It makes no commits of its own unless the owner wants versions.

With Keep versions on (Preferences, General), what agents change here is committed when their turn ends (`conversation/host/versions.ts`). The first commit holds what is there, and each later one only the files changed while agents worked, under the name Workstation, so the owner's own commits stay apart. What the owner has staged stays staged, their git hooks don't run, and nothing is pushed. Left out are ignored files, files over 10 MB, files that hold a saved secret, and repositories inside the folder. The owner's change to a file during a turn goes in with it, and turns side by side can share a commit. It is off until the owner says yes; an agent offers it once, after it first makes something here.

`workstation.json` records the layout. When a newer Workstation has other names for the folders, Core moves an older folder to them once, when it starts and before anything in it is open (`storage/layout.ts`): it first copies the folders that move and the settings to `~/.workstation/backups/layout-<number>-<time>/`, never writes over what is at the new place, and changes the paths kept in the settings and the conversation store. Layout 2 made `studio-code/` into `studio/` and `studios/` into `data/`. A Workstation from before then doesn't know the new names, so going back to one means moving the two folders back too.

The owner's folder is `WORKSTATION_DATA` when set, else the one chosen in Preferences, else `~/Workstation`. A change applies when Core restarts. A Core with another machine folder (`WORKSTATION_HOME`), such as a preview, keeps its owner's folder inside it.

Projects, sections and Athena's profile live in the conversation store, with files for the parts the owner edits.

## A new computer

Copy or clone the folder and point Workstation at it. Athena is told that this computer is new to it, and goes through `setup/README.md` with the owner. Sign-ins are always done again.

## Backing up

Preferences, General, Backup makes one file, now or every day, and puts one back; `workstation backup` and `workstation restore <file>` do the same in a terminal. The code is `lifecycle/backup.ts` and `lifecycle/restore.ts`, run apart from Core by `cli/backup.ts`.

- In it: the owner's folder with its git history, a consistent copy of the conversation store, secrets as they are stored, usage, activity and the record of what ran, and the studios' code. Left out: sign-ins, the owner token, the key of the secrets, settings for this computer, `node_modules` and other things built again, and repositories elsewhere.
- Secrets open only with the key of the computer they were saved on. On another one a restore leaves them out and says so.
- A restore first unpacks the file beside the owner's folder and checks all of it: that it is whole, that the store passes its own check, and that no newer Pi Durable wrote it. Then Core stops, the folder is swapped, and Core starts and is checked; if it is not healthy, everything goes back. The record that is there stays: a restore never replaces it. What was replaced is kept as `<folder>-before-restore-<time>` until the owner deletes it.
- A restore writes down what it is about to do before it moves anything (`core/restoring.json`). Cut off, as by a power cut, the rest is done by whatever comes next: Core, before it opens anything, or the next restore, update or `workstation back`. Each step is flushed to the disk before the one that relies on it (`storage/flush.ts`). The note that takes a restore back is written beforehand too, so a full disk cannot stop that. When what was unpacked is gone, as when it was deleted by hand, Core does not start: it would begin on an empty folder. It says where the data from before is and the command that goes on with it.
- Daily backups are thinned out to the number chosen. Ones made by hand are never removed.

They go to `~/.workstation/backups` unless another folder is set. The folder can also be tracked with git, all but what its `.gitignore` names: `state/`, `data/`, `conversations/`, databases and keys.

## Taking a conversation out

A conversation is exported as Markdown or as one HTML file, from its menu or with `/export` and `/export-html`. It holds the messages, the answers and what was on cards. Tool output and thinking stay out, and a tool is only named. Core replaces every saved secret's value and whatever has the shape of a key; pictures go in as they are. The HTML file has no scripts and loads nothing.

## Starting at login

Preferences, General, Start at login writes `~/.config/systemd/user/workstation.service` and enables it; switching it off removes the file. It is off unless switched on, and only the owner's own Core has it. The service runs the installed app, with the `PATH` it was switched on with. Restarts, updates and restores of a Core that is the service go through systemd (`lifecycle/service.ts`).

## Updates

Preferences, About and the status bar show when there is a newer [release](releases.md) on the channel the owner chose. Until that has one, or with From the code, they show when the branch the app was installed from, `main` unless there is none, has newer commits in the development folder or on the remote it follows. A commit that does not contain the one that runs is no update; it can still be named. An update starts in one of three ways: Update there, `workstation update` in a terminal, or a card an agent asks for with `admin_dev`, which names the commit and what it brings. Uncommitted work is never taken.

The work is `lifecycle/update.ts`, apart from Core. A release's package is fetched and checked; a commit is built: it fetches the commit, installs its packages by the lockfile, builds the page, and makes the package. Either is then tried on an empty home: Core must answer and every file of the page must come. Until then nothing changes. Then it stops Core once running answers have ended, makes a full backup, points `current` at the new version and starts it. If that is not healthy, it points back, puts the backup in place and starts the version from before; what the new one had written is kept beside the owner's folder. The way back, which is the version that was left and its backup, is written down before the switch (`lifecycle/left.ts`), so that an update cut off anywhere, as by a power cut, still has it. `workstation back` returns to the version from before with the data as it is now, also when Core is down. When a newer pi has changed the data so that the older version cannot read it, `workstation back --data` takes the data from before the update too, and keeps the other beside it. That backup is checked and unpacked before Core stops, and is never thinned out. One-off schedules whose time has passed come back switched off, since they most likely ran. Settings and schedules an older version does not know stay in their files, so they are there again with the newer one. Moving the two links is written down first (`app/links.json`) and a version is flushed before a link leads to it, so after a power cut the next update or `workstation back` knows how far it came.

While the version that runs has changes the branch does not, an update without a name says how many and changes nothing. `workstation update main` moves there all the same.

## Trying a version

`workstation try [branch or commit]` moves the installed app to work that is not finished, for the owner to live with and then keep or leave. Without a name it takes what is checked out in the development folder, only what is committed. It says what that brings and what it lacks, and asks. From there it is an update like any other: built and tried first, with a backup, and undone by itself when it does not run well. Answers that take longer than 90 seconds go on in the new version.

- **`workstation keep`** makes it the installed version, without a restart. `workstation back` still leads to the one from before.
- **`workstation back`** first says what it costs. When the trial stores data as before, only the version changes and nothing is lost. When it stores data in another way, the backup comes back and everything written since is set aside in `<folder>-before-restore-<time>`; it says how many messages that is. `--data` does this also when it is not needed. While Workstation runs from another folder, a trial cannot be left: stop it there first.

What tells these apart are marks taken before the trial (`lifecycle/marks.ts`): the layout of the owner's folder, and the shape of the conversation store and of the databases of the studios that come with Workstation. If the marks are the same and the older version still does not run, the trial goes on, and it says to use `--data`.

The trial is written down with the way back (`left.json`, `lifecycle/left.ts`), so one that is cut off anywhere can be left with `workstation back`, also when Core is down. Afterwards the ways back are what they were before it. While it runs, the version to return to, the one before that, their backups and the desktop app are never tidied away, and no update or second trial starts.

A version from before trials existed cannot be tried: it could not say that it is one. Only the owner can start, keep or leave a trial. An agent commits the work and asks them to.

While one runs, the status bar says Trial in the place of Update, with Keep and Go back in its pop-up; Preferences, About has the same. Go back says first what it costs. What is on trial comes from Core, so the notice is right also in a window that still shows the page from before.

## The installed app

The Workstation the owner uses is an app in `~/.workstation/app`, never the folder it is developed in. Saving a file while developing therefore restarts nothing, and agents, who can write to the development folder, cannot change what runs ([Safety](safety.md)). What is in it, its command and its parts are in [The app and its parts](parts.md).

It is in the machine folder and not under `~/.local/share`, because the fence can protect a folder only as a mount of its own: `~/.local` would then be cut in two for agents' programs, and moves and hard links between its folders would fail.

`mise run app:install` installs it from the newest commit on `main`, or one that is named. Started from a terminal, Core has a systemd scope of its own, so it stays when the terminal closes. `workstation uninstall` removes the app and leaves the owner's folder and the machine folder.

## Settings

Every setting is declared once in `packages/protocol/src/settings.ts`: its title, description, kind, default, and

- `place`: this browser or the machine.
- `scopes`: the levels that may set it. The most specific level that says something wins: conversation, project, machine.
- `applies`: when a change takes effect: at once, from the next request, when a conversation is made, or on restart.
- `local`: it belongs to this computer and is kept in the machine folder.

Preferences, its search and the command palette are drawn from these declarations. Frequent choices for one conversation are in its setup sidebar.
