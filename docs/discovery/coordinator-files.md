# The coordinator's files

Where the global coordinator's hand-written layers live, decided with Rajesh on 2026-12-21: in a folder he can open, edit and version, not in Core's store or Workstation's source. The folder is named for the role, `coordinator`, so renaming her from Athena changes nothing on disk.

## The folder

`~/Workstation/coordinator/` (the Workstation folder from Preferences, General):

| File           | What it holds                                                                                                          | Read                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `persona.md`   | Her name (frontmatter `name:`) and voice, personality and focus. Each `##` heading is a section on her page.           | Every turn, as the coordinator layer |
| `operating.md` | How she works: a copy of `apps/core/src/profiles/athena.md`, frontmatter and `{variables}` included.                   | Every turn, as her profile           |
| `notes.md`     | One fact per line, the always-loaded index, capped at 4,000 characters (moved from the top of the Workstation folder). | Every turn, in the state layer       |
| `topics/*.md`  | Details too long for a note. Her operating text points her there; she reads them with `read` when a task needs it.     | On demand                            |

The files are the truth. Core keeps a copy in the workspace (`profile.instructions`, `sections`, `operating`), reads the folder before each of her answers and when it starts, and writes it when the page or her tool changes something. An `athena` file in the owner's agents folder still replaces her profile, over `operating.md`.

## History

The folder is a git repository. Core commits every change with a one-line message: "Changed on her page", "<name>: changed operating.md", "Notes changed", and "Edited outside Workstation" for anything it finds changed when she starts a turn. Any edit can be reverted with git. Without git on the machine the files work and have no history.

## Upgrades

`operating.md` is never overwritten. Core records the hash of the built-in file it was made from (`.workstation.json`); when the shipped `athena.md` changes, her page shows an ⓘ beside "How she works" and a button that replaces the file with the new version (the old one stays in history).

## Editing

- The owner: her page in Preferences (name, instructions as sections, operating text) or any editor (the Folder row opens it).
- Herself: `admin_update_coordinator` with `file` (`persona`, `operating` or `topics/<name>.md`) and `write`, or `replace` and `with` for one passage that must be in the file once. Nothing outside the folder, and not `notes.md`, which keeps `admin_remember` and `admin_forget`. She changes them when the owner asks (her operating text says so).

## A Lead's file

A project's Lead may have `~/Workstation/projects/<name>/lead.md`, beside the project's `notes.md`: how it runs this project, read right after its profile (`coordinator.md`). It is edited on the project's settings page (Instructions, For the Lead only) or by the Lead with `admin_update_coordinator` and `file: "lead"`. It is not in a repository.

## Migration

On the first start after this change Core makes the folder: `persona.md` from her name and the owner's instructions kept in the store, `operating.md` from the built-in profile, `notes.md` moved from the top of the Workstation folder, `topics/` with a README, and the first commit. A file already there is never replaced, so this runs safely on every start. Code: `apps/core/src/conversation/coordinator-files.ts`; tests in `coordinator-files.test.ts`.
