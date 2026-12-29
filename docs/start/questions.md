---
title: Questions before you start
description: Short answers to what most people ask first, also where the answer is no.
order: 5
---

## Does my code leave my computer?

Yes, the parts an agent works with. What it reads goes to the provider of its model, which is Anthropic when you run on Claude Code. So does what you write. With a model that runs on this computer it stays here.

Workstation itself has no server and no account, and nobody gets your usage from it. On its own it asks GitHub for new versions. More in [Where your data goes](../look-up/safety.md#where-your-data-goes).

## What does it cost?

Workstation is free and open source. You pay for the models, to their providers: with an API key by use, or with a subscription you already have, up to its limits.

Athena, workers and schedules use models too, so work that goes on without you counts as well. You can [see it and set limits](../use/usage.md).

## May I use my Claude plan?

Workstation can run on the Claude Code that you installed and signed in to yourself. It does not change that program, and never asks for your sign-in, reads it or keeps it. What agents do counts against your plan's limits.

What a plan may be used for is up to Anthropic, and can change. We have not asked them about Workstation yet, so read [their terms for Claude Code](https://code.claude.com/docs/en/legal-and-compliance), or connect a provider with an API key instead. See [Models](models.md#use-claude-code).

## What happens when the computer is off?

Nothing runs, and your phone cannot reach it. There is no copy in a cloud that goes on. A schedule that was missed runs when the computer is on again, unless you chose to [skip it](../use/schedules.md).

Closing the window is fine: agents carry on while the computer is awake.

## What can agents reach?

They can change your projects and Workstation's own folder. They can read most of your other files, also hidden ones such as `~/.ssh`, and use your sign-ins to git and GitHub. They cannot reach Workstation's keys or your browsers' profiles, and cannot answer a card for you.

For code you do not trust, a project can have [a sandbox](../look-up/safety.md#the-sandbox-of-a-project). Read [what is not protected](../look-up/safety.md#what-is-not-protected) before you leave agents alone with something that matters.

## Can I go back?

- **What an agent changed:** undo one file or all of an answer in [Checking the work](../use/changes.md). What a command did elsewhere, such as a push, stays done.
- **An update:** `workstation back` returns to [the version from before](../look-up/updating.md#go-back).
- **All of it:** `workstation uninstall` takes the program away, and [your folder](../look-up/folder.md) stays.

## Does it work on a Mac or on Windows?

No. It needs [Linux on x86-64](install.md#what-you-need). On another computer or a phone you can open the Workstation that runs on your Linux computer: [On your phone](../use/phone.md).

## Can I depend on it?

Not yet. It is an early alpha, it changes often, and there is no stable version. Keep your projects in git, and make [backups](../look-up/backup.md).
