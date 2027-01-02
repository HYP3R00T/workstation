---
title: When something is wrong
description: What to look at first, and where to ask.
order: 10
---

## It does not open

```sh
workstation
```

This says what is installed and what runs. If it is stopped, run `workstation start`.

On Ubuntu the desktop app may need a permission of its own. `workstation desktop open` names it. Until then, use the browser version: `workstation web on`, then `workstation open`.

## The installer stops

It stops when bubblewrap is missing or does not start, and prints what to do. On Ubuntu see [the lines for it](../start/install.md#ubuntu-2310-and-later).

If it finds no version to install, add `--dev`. There is no stable version yet.

## The status bar says "No protection"

Agents run without the [fence](safety.md). Open **Preferences, System** for the reason and what to run.

## An answer failed

The message says why: a sign-in that ended, a limit, an overloaded provider. When it is solved, type `/continue`.

## An agent says it may not change a file

The file is outside the project. Tell the agent to ask for it, or add the folder to the project.

## A studio does not load

Its place in **Preferences, Studios & widgets** shows the error. An agent can read it too: open the studio's chat and say "it does not load". **Earlier versions** brings back one that worked.

## After an update

`workstation back` returns to the version from before.

## Logs

They are in `~/.workstation/logs`. Errors are also in the app: open **Activity** and choose **Failed**.

## Ask

Open **Preferences, System** and choose **Report a problem**, or run:

```sh
workstation report
```

It shows your version, your system, what agents run on, whether the fence works, and the last errors. Keys, folders, addresses and your name are taken out, but the name of a studio can be in an error. Read it, then copy it and choose **Open the form**: the [form on GitHub](https://github.com/HYP3R00T/workstation/issues/new?template=bug_report.yml) opens with the version and the system filled in. Paste the rest and say what you did. Everyone can read it there.

Nothing is sent by itself.
