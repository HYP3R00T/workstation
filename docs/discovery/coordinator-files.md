# The coordinator's files

Where the global coordinator's hand-written layers live, decided with Rajesh on 2026-12-21: in a folder he can open, edit and version, not in Core's store or Workstation's source. The folder is named for the role, `coordinator`, so renaming her from Athena changes nothing on disk; on 2026-12-21 it became part of the owner's folder (see [Your folder and the machine folder](data-folder.md)).

## The folder

`coordinator/` in the owner's folder (`~/Workstation` unless moved):

| File           | What it holds                                                                                                      | Read                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `persona.md`   | Her name (frontmatter `name:`) and voice, personality and focus. Each `##` heading is a section on her page.       | Every turn, as the coordinator layer |
| `operating.md` | How she works: a copy of `apps/core/src/profiles/athena.md`, frontmatter and `{variables}` included.               | Every turn, as her profile           |
| `notes.md`     | One fact per line, the always-loaded index, capped at 4,000 characters.                                            | Every turn, in the state layer       |
| `topics/*.md`  | Details too long for a note. Her operating text points her there; she reads them with `read` when a task needs it. | On demand                            |

The files are the truth. Core keeps a copy in the workspace (`profile.instructions`, `sections`, `operating`), reads the folder before each of her answers and when it starts, and writes it when the page or her tool changes something. An `athena` file in the owner's agents folder still replaces her profile, over `operating.md`.

## History

Until 2026-12-21 the folder was a git repository of its own and Core committed every change. It is now part of the owner's folder, which the owner may track with git as one repository, so Core makes no commits: her edits show as changes for the owner to review and commit.

## Upgrades

Core records the built-in file `operating.md` was made from (its hash and text, in `.workstation.json`). When the shipped `athena.md` changes, an untouched `operating.md` follows it, and an edited one takes the change by a three-way merge from that recorded text (or, for files made before the text was kept, the version with that hash in the repository's history), so her own edits and Workstation's updates both stay. Only when the merge conflicts, or no base is found, does her page show an ⓘ beside "How she works" and a button that replaces the file with the new version (the old one stays in the owner's git history, if they track the folder).

## Editing

- The owner: her page in Preferences (name, instructions as sections, operating text) or any editor (the Folder row opens it).
- Herself: `admin_update_coordinator` with `file` (`persona`, `operating` or `topics/<name>.md`) and `write`, or `replace` and `with` for one passage that must be in the file once. Nothing outside the folder, and not `notes.md`, which keeps `admin_remember` and `admin_forget`. She changes them when the owner asks (her operating text says so).

## A Lead's file

A project's Lead may have `~/Workstation/projects/<name>/lead.md`, beside the project's `notes.md`: how it runs this project, read right after its profile (`coordinator.md`). It is edited on the project's settings page (Instructions, For the Lead only) or by the Lead with `admin_update_coordinator` and `file: "lead"`. It is not in a repository.

## Migration

Core makes the folder when it is missing: `persona.md` from her name and the owner's instructions kept in the store, `operating.md` from the built-in profile, and `topics/` with a README. A file already there is never replaced, so this runs safely on every start. Code: `apps/core/src/conversation/coordinator-files.ts`; tests in `coordinator-files.test.ts`.
