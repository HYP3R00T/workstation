---
title: Schedules
description: Have work start at a time, on a repeat, or when something happens.
order: 6
---

## Set one up

The easiest way is to ask:

> Every weekday at eight, read the new issues and tell me which ones are urgent.

Or open **Schedules** and write one yourself. The text is sent just as if you had typed it, so `$skill` and `#agent` work there too.

## What can start it

| Start | Example |
| --- | --- |
| Once | Tomorrow at nine |
| Every so many minutes or hours | Every two hours |
| A calendar rule | Weekdays at eight, in the time zone you choose |
| A new file in a folder | Each PDF that lands in `~/Scans` |
| Something on GitHub | A new issue, pull request, comment or failed check |
| New mail | From your bank, through your own Gmail connection |

Folders are looked at every 30 seconds, GitHub and mail every five minutes. All that is new comes in one run.

Mail can come from anybody, so a mail schedule that an agent makes stays off until you switch it on.

## For an agent of yours

One of your [agents](../build/agents.md#give-it-a-schedule) can have a schedule: set it under **Preferences, Agents**, or ask Athena. It starts in its own conversation, remembers what it saw, and tells Athena what it finds.

## Where it runs

In one conversation, which then remembers the last time, or in a new one each time.

When you delete a project, the schedules that run in it go too.

While its last run still works, the next one is left out, and the schedule lists it with the reason. A file, mail or issue that comes meanwhile is not lost: it goes into the run after that.

## Only when there is something

A run shows in your Inbox when it starts. For a watch that mostly finds nothing, switch on **Only tell me when there is something**, or say so when you ask for it. Then a run that finds nothing new is only listed under its schedule, as "nothing new": no item in the Inbox, no notification, no unread mark. What it does find reaches you when the run ends, and a failure always does. When it is not clear what the answer says, you are told.

## When it ends

One that repeats can switch itself off, after a last day or after a number of runs. It then says so in your Inbox. Switch it on again, and it counts anew.

## When your computer was off

A run that was missed starts when the computer is on again. You can have it skipped instead. Something planned for one time always runs late.

To have Workstation there as soon as you sign in to the computer, switch on **Start at login** in **Preferences, System**.

## When it goes wrong

The second failure in a row puts one item in your Inbox, and no more until it has worked again. A schedule that starts itself over and over, ten times in half an hour, is switched off and you are told.
