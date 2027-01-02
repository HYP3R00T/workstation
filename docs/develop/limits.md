---
title: How limits are held
description: How Linux holds programs to memory and processor, what waits, and what happens at the limit.
order: 13
---

How to use it: [Memory and processor](../look-up/limits.md). This page is about how it is made.

What agents and studios run can take all of a computer: a build with many processes, a test that never frees anything, five studios at once. Workstation is meant to use little by itself. These limits are for when it does not, so that the computer stays usable and the rest of Workstation goes on. They are off until the owner turns them on. The code is `safety/fence/hold.ts`, which has Linux hold a group of programs to a limit, `safety/fence/room.ts`, which decides what counts and when new work waits, and `safety/fence/shares.ts`, which keeps what single projects and studios may use.

## Three steps

| Step                      | When                         | What happens                                                                                                 |
| ------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Normal use                | Below three quarters         | Nothing. Above half of the limit, background work starts one by one, three seconds apart, so that what one takes shows before the next |
| New work waits            | From three quarters          | New background work waits, and what nobody uses is closed. It ends below 65%, so that it does not go on and off |
| Linux ends a program      | At the limit                 | The largest program in the group ends. The rest goes on                                                      |

In 17 runs that were measured, Core with its agents peaked at about 1.5 GB in the middle, at more than 2 GB in four, and at 3.6 GB once.

## The switch and the numbers

Preferences, System has a switch (`limits.on`, off by default) and, while it is on, two sliders. All of it counts at once, without a restart, because programs start in their groups also while limits are off: then the groups have no limit, nothing waits and nothing is closed for memory, and what is in use still shows.

- **Memory** (`limits.memory`) is what Workstation may use in all, since that is how the owner thinks of it. 1 GB of it is for Core and the app's window, which are in no group, and agents and studios share the rest. The steps are every 2 GB, with the share of the computer beside them. The recommended one is a quarter of the computer, and 4 GB on one with 8 GB or more.
- **Processor** (`limits.threads`) is how many threads agents and studios may keep busy together, in steps of 2. Half of them is recommended.

The steps come from the computer (`limit-steps.ts` in the protocol package, which Core checks against too), and 2 GB and 2 threads always stay for everything else.

A project or a studio can have less of its own, in the project's settings and under Limits in the studio's menu, never more than all together: the smaller number counts, also when the computer's is lowered later. A studio without its own has the usual below, and a project without its own shares in all. New work of a project waits from three quarters of the project's own memory, and holds up no other project's. These numbers are in a file of the machine folder, as how much is right depends on the computer.

A limit set below what is in use would end a program that did nothing wild. Such a group first gets a tenth more than it uses, and that shrinks as its use does, until the new limit is reached.

## Who may change them

- **The owner** changes all of them.
- **Athena** reads them, and changes those of projects and studios within what all have together (`admin_settings`, limit). Where the owner chose the number, a card asks them first.
- **For the whole computer**, the switch among it, Athena only proposes: it counts after the owner's yes on a card, in every Admin mode. No agent lifts its own ceiling.

## What is in the group

Agents' commands, also in the background, Claude Code, the programs of MCPs, hooks, widgets' commands, the agents' browser, and studios' Core parts, each with all it starts. Core and the app's window are not in it, about 1 GB together: a program that runs wild must not end what shows it and could stop it. Chromium also moves its window to a group of its own, so it could not be held.

Inside the group two kinds have a smaller share too:

- **A studio's Core part** gets 512 MB (`studios.memory`) and two processor threads, with the programs it starts.
- **The agents' browser** gets 1.5 GB, also while limits are off, and ends whole at it, as half a browser is of no use.

When the processors are busy, the group gets half the weight of the person's own programs.

Claude Code is one program in its project's group, and all it starts stays with it: its commands, the MCP servers it runs, and its own helpers, which are no programs of their own. What a command leaves running ends with its step.

## What waits, and what never does

These wait and say "Waiting for memory" where they are listed: a helper or worker that would start, a schedule that is due, a studio's job. A helper that Claude Code starts itself waits too: Workstation lets that step through only when there is room, and the step says so. They start in their order as soon as there is room.

A message of the person's never waits, nor opening a studio, a button in one, or anything that already runs. Work that has waited ten minutes starts all the same, one a minute, because what fills the memory may itself be waiting for it.

While work waits, Core closes what nobody uses:

- the Core part of a studio not used for a minute, whose screen has not shown for six, under the rules of [resting](studios.md#resting): not with a job or a program under way, nor within an hour of a change that can be undone, nor when the owner said it never rests;
- a page of the agents' browser that has been quiet for a minute and that nobody watches.

Screens of studios kept loaded are the web page's own ([Studios](studios.md#quick-to-open-and-there-when-you-come-back)).

## When a program is ended

Whoever ran it says so, once. An agent reads after its command's output that Linux ended a program for want of memory and that it should do the work in smaller parts. A studio shows it as its error and starts again by the rules for a crash, and its jobs go on from what they saved. When nobody noticed, such as with a program deep inside a build, Activity has a line under "Outside any answer". The pop-up over the status bar's load shows how much of the limit is in use.

## How Linux holds it

systemd does it for a user without any rights of its own. Core makes a slice, `workstation-<hash of its machine folder>.slice`, with one inside it for each project, and sets `MemoryMax` and `CPUQuota` on them, also while they run. Each program starts in a scope of its own there, through `systemd-run --scope`, which becomes the program, so channels, signals and process numbers stay as they were. It takes about 15 ms a start.

- **No swap.** A limit that lets the rest go to swap only makes everything slow. `MemoryHigh`, which slows a program instead of ending it, was tried and stalls it for good.
- **`OOMPolicy=continue`,** or systemd stops the whole scope, so an agent's shell would end with the command it ran. Before systemd 253 a scope does not know it, and there all of it ends.
- **`--expand-environment=no`,** or systemd puts in what it takes for variables in a command, such as `${name}`, before the shell sees it.
- **The disk has no limit.** Linux does not let a user set one: the setting is taken and does nothing.
- **What is counted** is what programs hold, without copies of files, which Linux gives back when room is needed.

## Where Linux does not hold it

Without systemd for the user, on macOS, and in Workstation Dev, whose programs run inside the fence and reach no systemd, programs start as they are, and the log says why. New work still waits there on Linux: Core adds up what its programs hold. Workstation Dev as a whole may take 3 GB ([Development](development.md#workstation-dev)). To try the limit itself, run a [second Core](development.md#second-cores) from a terminal.
