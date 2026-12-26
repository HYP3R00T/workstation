# Limits on memory and processor

What agents and studios run can take all of a computer: a build with many processes, a test that never frees anything, five studios at once. Workstation is meant to use little by itself. These limits are for when it does not, so that the computer stays usable and the rest of Workstation goes on. The code is `fence/hold.ts`, which has Linux hold a group of programs to a limit, and `fence/room.ts`, which decides when new work waits.

## Three steps

| Step                      | When                         | What happens                                                                                                 |
| ------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Normal use                | Below three quarters         | Nothing. Above half of the limit, background work starts one by one, three seconds apart, so that what one takes shows before the next |
| New work waits            | From three quarters          | New background work waits, and what nobody uses is closed. It ends below 65%, so that it does not go on and off |
| Linux ends a program      | At the limit                 | The largest program in the group ends. The rest goes on                                                      |

The limit is 3 GB for agents and studios together, so waiting begins at 2.25 GB. Preferences, System changes it (`limits.memory`), at once, and it is never more than three quarters of the computer's memory. In 17 runs measured on the owner's computer, Core with its agents peaked at about 1.5 GB in the middle, at more than 2 GB in four, and at 3.6 GB once.

## What is in the group

Agents' commands, also in the background, Claude Code, the programs of MCPs, hooks, widgets' commands, the agents' browser, and studios' Core parts, each with all it starts. Core and the app's window are not in it, about 1 GB together: a program that runs wild must not end what shows it and could stop it. Chromium also moves its window to a group of its own, so it could not be held.

Inside the group two kinds have a smaller share too:

- **A studio's Core part** gets 512 MB (`studios.memory`, from its next start) and two processor threads, with the programs it starts.
- **The agents' browser** gets 1.5 GB, and ends whole at it, as half a browser is of no use.

When the processors are busy, the group gets half the weight of the person's own programs. With nothing else to do, it may use them all.

## What waits, and what never does

These wait and say "Waiting for memory" where they are listed: a helper or worker that would start, a schedule that is due, a studio's job. They start in their order as soon as there is room.

A message of the person's never waits, nor opening a studio, a button in one, or anything that already runs. Work that has waited ten minutes starts all the same, one a minute, because what fills the memory may itself be waiting for it.

While work waits, Core closes what nobody uses:

- the Core part of a studio not used for a minute, whose screen has not shown for six, under the rules of [resting](studios.md#resting): not with a job or a program under way, nor within an hour of a change that can be undone, nor when the owner said it never rests;
- a page of the agents' browser that has been quiet for a minute and that nobody watches.

Screens of studios kept loaded are the web page's own ([Studios](studios.md#quick-to-open-and-there-when-you-come-back)).

## When a program is ended

Whoever ran it says so, once. An agent reads after its command's output that Linux ended a program for want of memory and that it should do the work in smaller parts. A studio shows it as its error and starts again by the rules for a crash, and its jobs go on from what they saved. When nobody noticed, such as with a program deep inside a build, Activity has a line. The pop-up over the status bar's load shows how much of the limit is in use.

## How Linux holds it

systemd does it for a user without any rights of its own. Core makes a slice, `workstation-<hash of its machine folder>.slice`, with `MemoryMax`, and each program starts in a scope inside it through `systemd-run --scope`, which becomes the program, so channels, signals and process numbers stay as they were. It takes about 15 ms a start.

- **No swap.** A limit that lets the rest go to swap only makes everything slow. `MemoryHigh`, which slows a program instead of ending it, was tried and stalls it for good.
- **`OOMPolicy=continue`,** or systemd stops the whole scope, so an agent's shell would end with the command it ran. Before systemd 253 a scope does not know it, and there all of it ends.
- **The disk has no limit.** Linux does not let a user set one: the setting is taken and does nothing.
- **What is counted** is what programs hold, without copies of files, which Linux gives back when room is needed.

## Where Linux does not hold it

Without systemd for the user, on macOS, and in Workstation Dev, whose programs run inside the fence and reach no systemd, programs start as they are, and the log says why. New work still waits there on Linux: Core adds up what its programs hold. Workstation Dev as a whole may take 3 GB ([Development](../development.md#workstation-dev)). To try the limit itself, run a [second Core](../development.md#second-cores) from a terminal.
