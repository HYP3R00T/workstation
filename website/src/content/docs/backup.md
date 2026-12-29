---
title: Backups
description: Everything in one file, by hand or every day.
group: Look up
order: 6
---

## Make one

```sh
workstation backup
```

Or in **Preferences, System, Backup**, where you can also have one made every day and choose how many to keep. Ones you make by hand are never removed. One is made before each update as well.

They go to `~/.workstation/backups`. Another disk is safer. The folder you choose in Preferences counts for the daily backups and for **Back up now**. In a terminal, name it each time: `workstation backup --into <folder>`.

## What is in it

Your whole folder with its git history, the conversations, secrets, usage and the record of what ran.

Not in it: sign-ins, settings of this computer, packages that can be fetched again, and your projects' own repositories.

> **Secrets open only on the computer they were saved on.** On another one they are left out, and the restore says so.

## Put one back

```sh
workstation restore <file>
```

The file is checked in full before anything changes. If Workstation does not run well with it, everything goes back to how it was. What was replaced is kept beside your folder until you delete it.

The file is an ordinary `.tar.gz`, so you can open it without Workstation.

## Only a studio's data

A studio's menu in **Preferences, Studios & widgets** saves its data as one file and puts one back.
