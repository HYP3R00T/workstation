---
title: Install Workstation
description: One command puts Workstation on a Linux computer. It needs no password and asks nothing.
order: 1
---

> **An early alpha.** Workstation changes often and things will break. Try it, but do not depend on it yet.

## What you need

- **Linux on x86-64.** Arch Linux is used every day. Ubuntu 24.04 was installed once. Other systems have not been tried, and macOS and Windows are not supported yet.
- **bubblewrap**, from your system's packages. It makes the [fence](../look-up/safety.md) that keeps agents away from Workstation's own keys and your browsers' profiles, and from changing files outside your projects. Without it nothing is installed.
- **A model.** Either an API key of a provider such as Anthropic or OpenAI, or Claude Code installed on the same computer. You can add it after installing.

```sh
# Arch Linux
sudo pacman -S bubblewrap

# Ubuntu
sudo apt install bubblewrap
```

## Ubuntu 23.10 and later

Ubuntu keeps programs from doing what bubblewrap needs, so allow it first. These lines switch on the profile that Ubuntu itself has for it:

```sh
sudo apt install apparmor-profiles
sudo ln -sf /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/
sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict
```

The desktop app needs a permission as well. The installer names it at the end.

## Install

```sh
curl -fsSL https://workstation.hyperoot.dev/install.sh | sh -s -- --dev
```

This gets the newest version, checks it, and installs the command `workstation`, the program that runs in the background and the desktop app. Then it starts. Everything goes into your home folder, for you alone.

`--dev` asks for the newest dev version. There is no stable version yet, so for now this is the only kind there is.

Is Workstation installed already? Then this changes nothing. Use `workstation update`.

You can add to the end of the line:

| Option | What it does |
| --- | --- |
| `--web` | Turns on the browser version as well |
| `--no-desktop` | Leaves the desktop app out |
| `--no-start` | Installs without starting |

## Open it

Workstation is now among your applications. From a terminal:

```sh
workstation desktop open
```

Rather use your browser? Turn that version on once, then open it. The link signs you in.

```sh
workstation web on
workstation open
```

Go on with [your first steps](first-steps.md).

## Remove it

```sh
workstation uninstall
```

This takes the program away. Your folder, `~/Workstation`, stays where it is.
