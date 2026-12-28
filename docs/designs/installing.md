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

It gets the newest stable version, checks it, installs the command, Core and the desktop app, and starts Core. It asks nothing and needs no password. It tries bubblewrap first, and where that does not work it installs nothing and says what to do ([Safety](safety.md#the-fence)); Ubuntu needs a permission for the desktop app as well, which it names at the end. Where Workstation is installed already it changes nothing and names `workstation update`. After `| sh -s --` it takes:

- `--dev` for the newest dev version, and each new one from then on.
- `--web` to turn the browser version on.
- `--no-desktop` to leave the desktop app out.
- `--no-start` to install only.

Until the first stable version is published ([Releases](releases.md#what-a-release-has)) only `--dev` finds one to install, and the script says so.

## Running

- Opening the desktop app starts Core when it does not run, but not while an update runs. Closing it leaves Core running.
- `workstation` says what is installed and what runs. `workstation stop` stops Core, and `workstation start` starts it. Stopped while the desktop app is open, Core stays stopped until the owner starts it there or opens the app again.

## Updating

There is one way, `workstation update`. It brings every part that is installed to the newest version, and adds none: an app that was left out or removed stays away, and the browser version stays off. The notice in the desktop app and in the browser starts the same program.

A new version is fetched and tried first, with its desktop app, while the one from before runs on. Then Core stops, a backup is made and the new version starts; the desktop app says that it updates, and opens again by itself. When the new version does not run well, the one from before comes back by itself. `workstation back` does it by hand.

Only the version that runs and the one from before are kept, of Core and of the desktop app. An update removes the rest, with what failed or cut-off tries left. One that a program still runs from goes at a later update. Backups of the owner's data are no versions, and are kept by rules of their own.

`workstation channel stable` or `dev`, or the switch at the top of Preferences › System, says which versions count:

- **Stable**: the ones that proved themselves.
- **Dev**: every change once it is merged.

Both come from GitHub. An app that was installed from its source goes over to them with its first update ([Releases](releases.md#in-the-app)).

## From a change to a stable version

1. A change is made and tried in [Workstation Dev](../development.md#workstation-dev), which is apart from the Workstation in use: a data folder, Core, page and desktop window of its own.
2. When the owner is content they tell Athena, who asks for the merge into `main` on one card.
3. The merge gives every package the next dev version and has GitHub make a dev version: every part, with one version and its notes.
4. Whoever chose Dev gets the notice, updates, and uses it with their real work.
5. When it proves itself, the owner tells Athena, who asks on a card whether it is a patch, a minor or a major version (`admin_dev`, release). GitHub then makes the stable version from the same code, and everyone gets it.

## What only a developer has

`workstation update <commit>` works on a computer where Workstation was installed from its source. `workstation help dev` says so there. Elsewhere it does not exist, and the help does not name it.
