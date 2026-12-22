# Data and settings

## Two folders

What Workstation keeps is split by whether it goes with the owner or stays with this computer. The code is `apps/core/src/storage/home.ts`.

| Folder                                       | Holds                                                                                                                         | Moves |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----- |
| Owner's folder, `~/Workstation` unless moved | Athena's files, projects, what conversations made, settings, studios, the conversation store                                  | Yes   |
| Machine folder, `~/.workstation`             | Sign-ins, the owner token, browser sessions, secrets and their key, settings for this computer, the search index, logs, usage, output of background commands, copies of files agents changed (`restore/`) | No    |

Losing the machine folder costs sign-ins and logs, never work. Everything is readable by the owner only.

```text
~/Workstation/
  workstation.json      marks the folder and the computers it was used on
  coordinator/          persona.md, operating.md, notes.md, topics/
  projects/<name>/      notes.md, lead.md, outputs, scratch/
  conversations/<name>/ outputs/, scratch/, attachments/
  settings/             preferences.json, schedules.json, studios.json
  setup/                what a new computer needs
  hooks/<name>.md       the owner's hooks
  studio-code/<id>/     each studio's code
  studios/<id>/         each studio's data
  state/                durable.sqlite, the conversation store; not for git
```

Core makes what is missing and never replaces a file that is there. It makes no commits: what to track is the owner's choice.

The owner's folder is `WORKSTATION_DATA` when set, else the one chosen in Preferences, else `~/Workstation`. A change applies when Core restarts. A Core with another machine folder (`WORKSTATION_HOME`), such as a preview, keeps its owner's folder inside it.

Projects, sections and Athena's profile live in the conversation store, with files for the parts the owner edits.

## A new computer

Copy or clone the folder and point Workstation at it. Athena is told that this computer is new to it, and goes through `setup/README.md` with the owner. Sign-ins are always done again.

## Backing up

Track the folder with git, all but `state/`. Copy the store while Core is stopped, or while it runs:

```sh
sqlite3 state/durable.sqlite "VACUUM INTO 'backup.sqlite'"
```

A copy opens only with the Pi Durable that wrote it or a newer one, so note the Workstation commit beside it.

## Updates

Preferences, About shows when the remote has newer commits. Update now takes a snapshot of the store, moves the checkout forward, installs, builds, restarts and checks Core, and puts everything back if it is not healthy. It refuses when the checkout has commits of its own.

## Settings

Every setting is declared once in `packages/protocol/src/settings.ts`: its title, description, kind, default, and

- `place`: this browser or the machine.
- `scopes`: the levels that may set it. The most specific level that says something wins: conversation, project, machine.
- `applies`: when a change takes effect: at once, from the next request, when a conversation is made, or on restart.
- `local`: it belongs to this computer and is kept in the machine folder.

Preferences, its search and the command palette are drawn from these declarations. Frequent choices for one conversation are in its setup sidebar.
