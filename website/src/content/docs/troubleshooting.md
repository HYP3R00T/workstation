---
title: When something is wrong
description: What to look at first, and where to ask.
group: Look up
order: 10
---

## It does not open

```sh
workstation
```

This says what is installed and what runs. If it is stopped, run `workstation start`.

On Ubuntu the desktop app may need a permission of its own. `workstation desktop open` names it. Until then, use the browser version: `workstation web on`, then `workstation open`.

## The installer stops

It stops when bubblewrap is missing or does not start, and prints what to do. On Ubuntu see [the lines for it](/docs/install/#ubuntu-2310-and-later).

If it finds no version to install, add `--dev`. There is no stable version yet.

## The status bar says "No protection"

Agents run without the [fence](/docs/safety/). Open **Preferences, System** for the reason and what to run.

## An answer failed

The message says why: a sign-in that ended, a limit, an overloaded provider. When it is solved, type `/continue`.

## An agent says it may not change a file

The file is outside the project. Tell the agent to ask for it, or add the folder to the project.

## A studio does not load

Its place in **Preferences, Studios & widgets** shows the error. An agent can read it too: open the studio's chat and say "it does not load". **Earlier versions** brings back one that worked.

## After an update

`workstation back` returns to the version from before.

## Logs

They are in `~/.workstation/logs`. Errors are also in the app, under Activity.

## Ask

Open an [issue on GitHub](https://github.com/HYP3R00T/workstation/issues) with your system, the version from `workstation`, and what you did. Take private things out of a log before you paste it.
