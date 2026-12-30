---
title: The workstation command
description: Everything you can do from a terminal.
order: 1
---

## Everyday

| Command | What it does |
| --- | --- |
| `workstation` | Says what is installed, what runs, and its memory |
| `workstation start` | Starts it in the background |
| `workstation stop` | Stops it, once running answers have ended |
| `workstation restart` | Stops it and starts it again |
| `workstation chat` | Talks with Athena in the terminal |

`workstation chat "How is the website going?"` asks one question.

## Opening it

| Command | What it does |
| --- | --- |
| `workstation desktop open` | Opens the desktop app |
| `workstation desktop install` | Adds the desktop app. `remove` takes it away, `close` closes it |
| `workstation web on` | Turns the browser version on. `off` turns it off |
| `workstation open` | Opens the browser version, signed in |
| `workstation login` | Prints a link to sign in with |
| `workstation phone` | Connects [your phone](../use/phone.md): sets Tailscale up, asks about your home network, and shows a code to scan. Then press Allow in Workstation |
| `workstation phone home on` | The same over your home network. `off` closes that |
| `workstation phone off` | Closes both, for every other device |
| `workstation phone <address>` | Opens Workstation at the address another private network gives this computer |

## Versions

| Command | What it does |
| --- | --- |
| `workstation update` | Brings all that is installed to the newest version |
| `workstation channel` | Says which versions you get. Add `stable` or `dev` to change it |
| `workstation back` | Returns to the version from before |
| `workstation back --data` | The same, with the data from then |

## Your data

| Command | What it does |
| --- | --- |
| `workstation backup` | Saves everything in one file |
| `workstation restore <file>` | Puts a backup back |
| `workstation uninstall` | Takes Workstation away. Your data stays |

## When something is wrong

| Command | What it does |
| --- | --- |
| `workstation report` | Shows what helps to find [a problem](troubleshooting.md#ask): version, system and last errors. Works while Workstation is stopped, and sends nothing |

## For scripts

With `--json` each line it prints is an object. `chat` does not have it, and `backup` and `restore` do this by themselves when their output goes to another program. The last one has `"ok"`, and the exit code says the same.
