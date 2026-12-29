---
title: Your folder
description: What is in ~/Workstation, what stays on this computer, and how to move.
order: 3
---

Workstation keeps two folders. One is yours and can move with you. The other belongs to this computer.

## Yours: ~/Workstation

```text
~/Workstation/
  coordinator/     Athena: who she is, how she works, what she knows
  projects/        each project's notes, and how its Lead runs it
  conversations/   files that conversations made, and copies of chats from elsewhere
  settings/        preferences, schedules, saved prompts, tasks
  skills/          skills
  agents/          agents of your own
  tools/           tools
  hooks/           hooks
  mcp/             MCP servers
  widgets/         widgets, Workstation's own too
  studio/          the code of studios
  data/            what studios keep
  artifacts/       mock-ups and documents
  setup/           notes for setting up a new computer
  state/           the conversations themselves
```

Everything but `state` and `data` is plain files. Read and change them in your editor.

To keep the folder somewhere else, change **Workstation folder** in Preferences, System.

## This computer's: ~/.workstation

Sign-ins, keys, secrets, logs, usage, backups and the program itself. Agents cannot read what is secret in it. If you lose this folder you lose those, and none of your projects or conversations.

## Keep it in git

The folder can be a repository. Its `.gitignore` already leaves out what does not belong there: conversations, studios' data, artifacts and keys. Conversations are in [backups](backup.md).

## Move to a new computer

1. Install Workstation there.
2. Copy `~/Workstation` over, or restore a [backup](backup.md).
3. Point Workstation at the folder, and sign in to your providers again.

Sign-ins and secrets do not move. Athena knows that the computer is new, and goes through `setup/README.md` with you.
