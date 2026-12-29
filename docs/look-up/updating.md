---
title: Updates
description: Get new versions, and go back when one is not for you.
order: 5
---

## Update

The status bar says when there is a new version, with what is new in it. Press **Update** there, or run:

```sh
workstation update
```

The new version is fetched and tried while the old one still runs. Running answers may finish. Then a backup is made and the new version starts. The desktop app opens again by itself, and what you had typed is still there.

If the new version does not run well, the old one comes back by itself.

An update brings what is installed to the newest version and adds nothing: a desktop app that you left out stays away.

## Go back

```sh
workstation back
```

This returns to the version from before, with your data as it is now. If the newer version changed the data so that the older one cannot read it, add `--data`. You then also get the data from before the update, and the newer data is kept beside it.

## Stable or dev

| Channel | What you get |
| --- | --- |
| Stable | Versions that have proved themselves |
| Dev | Every change, soon after it is made |

Change it at the top of **Preferences, System**, or with `workstation channel stable`. There is no stable version yet.

What changed in each version is under **What's new** beside Update, for stable versions in the [changelog](../../CHANGELOG.md), and for every version under [Releases](https://github.com/HYP3R00T/workstation/releases).
