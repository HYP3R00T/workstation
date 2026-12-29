---
title: Safety
description: What agents can reach, what they can change, what only you can do, and what is not protected.
order: 7
---

An agent works with your account, so it could do whatever you can. Workstation holds it back in one way above all: **it cannot answer for you.**

## The fence

Every command an agent runs, and every studio, hook and widget, runs inside a fence made with [bubblewrap](https://github.com/containers/bubblewrap). There is no switch for it. Only work on [another computer](#what-is-not-protected) is outside. If it cannot be made, the status bar says **No protection**, and Preferences, System tells you what to do.

Inside the fence:

| | |
| --- | --- |
| **Can be changed** | Your projects' folders, `~/Workstation` without its settings, temporary folders and the caches of common tools |
| **Can be read** | Most of the rest of your files |
| **Is not there** | Workstation's keys and sign-ins, your browsers' profiles, the camera and the microphone |

What you said in other programs, such as Codex, gets a card of its own the first time ([What agents remember](../use/memory.md#what-you-said-in-other-programs)). That holds for the tool made for it: without your yes a command could still open those files, as it could your others.

For any other file or folder an agent asks on a card. Your yes counts for that place, in that conversation, for a day.

> **Agents can read your other files.** That includes hidden folders such as `~/.ssh`, because git and similar tools need them. For a project where this matters, use the sandbox below.

## What only you can do

- Answer a card.
- Switch on a tool, a hook, a server or a studio from elsewhere, or give a studio more than its own files.
- Change spending limits and safety settings.
- Update Workstation, or restore a backup.
- Install a program for the whole computer.

## The sandbox of a project

**Run in a sandbox**, in a project's settings, holds that project tighter. Its agents see their own folders, hidden folders with tools and sign-ins, and nothing else of yours. You can also switch its network off, or allow only the websites you name.

Use it for code you do not trust yet.

## Where your data goes

What an agent reads goes to the provider of its model. Text and files also go to the services you connect. Workstation itself has no server and no account.

What comes from the web, from mail or from a server is marked as outside text, so that an agent does not take it for an order from you. A model can still be misled, so keep an eye on work that reads such text.

## What is not protected

- **Other computers.** If you add one in **Preferences, Tools**, agents can run commands there as you, with no fence. You are asked each time, unless a project is set to use that computer.
- **Programs outside the fence.** A coding agent that you start in a terminal of your own has all your rights. So have Claude Code itself and the servers and plugins you added to it, though the commands it runs for an agent are inside. A plugin of Claude Code's with a hook that rewrites commands can even take the fence off them, so install only plugins you trust.
- **What you run later.** An agent can change a script in your project, and it runs with your rights when you start it. Look at the changes first.
- **Your sign-ins to git and GitHub.** Agents can use them. That is what makes them useful.
- **Harm inside a project.** An agent can delete files there. Use git, and see [Checking the work](../use/changes.md).
- **The switch "Agents may change my whole home folder".** It is off. With it on, an agent could change what starts with your computer, outside the fence.

## Report a problem

Please report a security problem in private, as [the security policy](https://github.com/HYP3R00T/workstation/security/policy) says, and not in a public issue.
