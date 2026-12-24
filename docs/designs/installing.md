# Installing, updating and releasing

How Workstation gets onto a computer, stays new there, and gets from a change to a version that others can install. What an installed part is made of is in [Parts](parts.md), and how a release is made in [Releases](releases.md).

## What there is to install

Everything has one version and is released together.

| Part          | What it is                                                                     | Installed                                   |
| ------------- | ------------------------------------------------------------------------------ | ------------------------------------------- |
| Core          | What runs in the background, with the command `workstation`                    | Always                                      |
| Desktop app   | A window on Core                                                               | Unless it is left out, and it can be removed |
| Browser version | The same page at an address of its own                                       | Off, until the owner turns it on            |

The page itself is part of Core, because the desktop app shows it too. So the browser version is a switch and no download: `workstation web on`.

## Installing

```sh
curl -fsSL https://raw.githubusercontent.com/HYP3R00T/workstation/main/install.sh | sh
```

It gets the newest stable version, checks it, installs the command, Core and the desktop app, and starts Core. It asks nothing and needs no password. Where Workstation is installed already it changes nothing and names `workstation update`. After `| sh -s --` it takes:

- `--beta` for the newest version of all, and betas from then on.
- `--web` to turn the browser version on.
- `--no-desktop` to leave the desktop app out.
- `--no-start` to install only.

There is nothing to install until the first release is published ([Releases](releases.md#what-a-release-has)); it says so then.

## Running

- Opening the desktop app starts Core when it does not run, but not while an update runs. Closing it leaves Core running.
- `workstation` says what is installed and what runs. `workstation stop` stops Core, and `workstation start` starts it. Stopped while the desktop app is open, Core stays stopped until the owner starts it there or opens the app again.

## Updating

There is one way, `workstation update`. It brings every part that is installed to the newest version, and adds none: an app that was left out or removed stays away, and the browser version stays off. The notice in the desktop app and in the browser starts the same program.

A new version is tried first, and a backup is made. When it does not run well, the one from before comes back by itself. `workstation back` does it by hand.

`workstation channel stable` or `beta`, or Updates you get in Preferences › About, says which versions count:

- **Stable**: the ones that proved themselves.
- **Beta**: every change once it is merged.

An app that was installed from its source has a third choice, From the code (`source`), and has it until the owner chooses another: each change once it is merged, built on that computer. It is the only one with the [sign-in with a Claude plan](releases.md#what-a-release-leaves-out).

## From a change to a stable version

1. A change is made and tried in [Workstation Dev](../development.md#workstation-dev), which is apart from the Workstation in use: a data folder, Core, page and desktop window of its own.
2. When the owner is content they tell Athena, who asks for the merge into `main` on one card.
3. The merge has GitHub make a beta: every part, with one version and its notes.
4. Whoever chose Beta gets the notice, updates, and uses it with their real work.
5. When it proves itself, the owner tells Athena, who asks on a card to release it as stable (`admin_release`). GitHub then makes the stable version from the same commit, and everyone gets it.

## What only a developer has

`workstation try`, `keep` and `preview`, `workstation channel source` and `workstation update <commit>` work on a computer where Workstation was installed from its source. `workstation help dev` lists them there. Elsewhere they do not exist, and the help does not name them.
