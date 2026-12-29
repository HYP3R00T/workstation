---
title: Memory and processor
description: Keep your computer quick while agents build, test and render.
order: 8
---

Workstation itself uses little. What agents start can use a lot: a build, a test that never ends, five studios at once.

## Switch it on

**Preferences, System, Limit what agents and studios use.** It is off until you turn it on. Then choose:

- **Memory:** what Workstation may use in all. A quarter of your computer's is recommended.
- **Processor:** how many threads agents and studios may keep busy. Half is recommended.

A project or a studio can have less of its own: a project in its settings, a studio under Limits in its menu.

## What happens when it gets tight

| Used | What happens |
| --- | --- |
| Below three quarters | Nothing |
| From three quarters | New background work waits. Studios that nobody uses are closed |
| At the limit | The largest program ends, and the rest goes on |

What waits says **Waiting for memory**. After ten minutes it starts all the same, one thing a minute.

Your own messages never wait, and neither does anything that already runs. The agent is told when its program was ended, so that it can do the work in smaller parts.

The pop-up over the status bar's load shows what uses how much.

## Studios

A studio that nobody uses for ten minutes goes to sleep, and wakes in about half a second. Choose another time in **Preferences, Studios & widgets**.

## Where it does not work

Limits are held by systemd, so they need a Linux that uses it. Without it, new work still waits when memory runs short.
