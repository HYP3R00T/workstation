# Releases and updates

Every merge into `main` that changes the app becomes a dev version, by itself. A stable version is made by hand, from the newest dev version, once that proved itself. Workstation looks for new versions every hour, and the owner clicks Update. The one who develops Workstation gets it from GitHub like everyone else, on the Dev channel. [Installing and updating](installing.md) has the whole way at a glance.

## From a commit to an update

1. Work happens on a branch, in [Workstation Dev](../development.md#workstation-dev).
2. Right before the merge every package gets the next dev version, such as `0.2.0-dev.5`, in one commit on that branch: `node apps/core/src/cli/raise-version.ts`. Athena's merge does it by itself.
3. The merge into `main` starts `.github/workflows/release.yml`. It reads the version from the files. When no release has it, it writes the notes from the commits with [git-cliff](https://git-cliff.org), has the files built and started once, the desktop app too, on an invisible desktop with all of its tests, and publishes them as a pre-release. When one has it, there is nothing to do.
4. Workstation on the Dev channel says that there is an update. Its notes are under What's new. Update fetches the package and its desktop app, checks and tries it, and once running answers have ended makes a backup and restarts into it. A version that does not run well is left again by itself.
5. When the newest dev version has proved itself, the owner tells Athena, who asks on a card (`admin_dev`, release, `install/lifecycle/stable.ts`): patch, minor or major, with the one that the commits call for named. Their choice starts Release on GitHub. It can be started by hand there too (Actions, Release, Run workflow). The same code is built again with the stable version in its files, and every channel gets it.

The files say what was released: `main` has the version of its newest dev release, and every tag has its own. So a tag is all it takes to go back to a version. All packages have one version, and the structure test holds them to it: they are built into one app, and apart nobody could say which of them fit together. They use each other as `workspace:*`, which becomes that exact version when one is packed for npm. None is published there yet.

A stable version is one commit on top of the newest dev version, with only the numbers in it. GitHub keeps it under its tag. `main` changes only through pull requests, so it goes on with the dev version until the next merge, which counts from the stable one.

## The workflows

`release.yml` decides on the version and publishes. What is published is built by a workflow of its own, which gets the version and the commit, and keeps its files for `release.yml`: `release-computer.yml` makes those for computers, `release-android.yml` the APK for phones. Packages on npm would get another one beside them.

The APK takes about a quarter of an hour, so computers do not wait for it: it is added to the release when it is done, and one that fails leaves the release as it is. A dev version has an APK only when `apps/android` or `packages/protocol` changed since the last release that has one; a stable version always has. There is none while the repository lacks the secrets `ANDROID_KEYSTORE` and `ANDROID_KEYSTORE_PASSWORD`, since a phone takes an update only with the same signature.

## Versions

They follow [Semantic Versioning](https://semver.org). `install/lifecycle/raise-version.ts` finds the next one from the tags of the releases, by the rules in `base/shared/version.ts`, and `pnpm version` writes it into the packages.

- Dev versions count on: `0.2.0-dev.1`, `0.2.0-dev.2`. After the stable `0.2.0` they go on at `0.2.1-dev.1`, the lowest that comes next. What the changes amount to is decided with the stable version.
- A pull request that changes the app and has a version that is out already fails its check Version. A version that never came out, because a check failed, is used again. When two pull requests have the same one, the second gets its next version after `main` is merged into it.
- For the stable version the owner chooses the number that goes up. The card names the one that the changes call for: a breaking change (`!`, or `BREAKING CHANGE:`) raises the first number, or the middle one before 1.0, a feature the middle one, all else the last. One that is lower than the newest dev version is refused, since whoever has that would never be offered it. So after `0.2.0-dev.5` it can be `0.2.0` or `1.0.0`, and not `0.1.1`.
- A stable version is always made of the newest dev version. One that is named and is not the newest is refused: a newer one came since it was tried.
- When only `docs`, `test`, `ci`, `chore` and `style` commits came since the last release, the version may stay, and there is no new release.
- Merges close together can share a dev version: one is made at a time, and of those that wait only the newest.

## The changelog

It is the list of [releases on GitHub](https://github.com/HYP3R00T/workstation/releases), and What's new in the app; `CHANGELOG.md` only leads there. The notes come from the subjects of `feat`, `fix` and `perf` commits and of breaking ones, so a subject says what changes for the owner. The workflow puts the warning that Workstation is an alpha before them. They begin with what the release newly allows, from the `Allows:` lines ([Development](../development.md#hooks-and-ci)). A dev version's notes hold what came since the release before it; a stable version's hold everything since the last stable one. After several dev versions the app shows the notes of each that was missed.

pi, whose releases this follows, has entries written by hand under `[Unreleased]` in a file for each package, and a script on a developer's computer that raises the version, commits, tags and pushes. [Changesets](https://changesets.dev) keeps such entries in files of their own and raises versions through a pull request; it is made for packages that are published apart. Here many agents work side by side and everything has one version, so the commits say it already.

## What a release has

| File                                               | What it is                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| `workstation-<version>-linux-x64.tar.gz`           | [The package](parts.md#the-package). It names the desktop app of the same version |
| `workstation-desktop-<version>-linux-x64.tar.gz`   | The desktop app                                                                   |
| `workstation-installer-<version>-linux-x64.tar.gz` | The desktop app as the download for a computer without Workstation                |
| `workstation-<version>-android.apk`                | The phone app, when it changed                                                    |
| `release.json`                                     | Its version, its commit, and the commits it holds                                 |
| `SHA256SUMS`                                       | The checksums of these                                                            |

It is published as a draft first, so nobody is offered one that has only some of its files. The jobs that build may only read the repository; the one that publishes runs nothing of what was built.

Nothing is published while the repository variable `PUBLISH_RELEASES` is not `true`. The files are then built and checked all the same, and not kept: anyone with a GitHub account could download what a run of a public repository keeps. A pull request that changes how releases are made does that too.

## What a release leaves out

Core offers the sign-ins that pi's library has. Anthropic lets no other product offer the sign-in with a Claude plan, open source or not, and whatever library is underneath. So Workstation has none, in a release or built from the source (`withKeyOnly` in `models/providers/host.ts`): Claude works there with an API key, and a plan that was signed in to before is not used. A Claude plan is used through the [Claude Code installed on the computer](claude-code.md). The Google AI Ultra plan is in neither, since pi's library leaves it out: Google approves each app's own client.

## In the app

- **The Stable or Dev switch** at the top of Preferences › System says which releases count. It belongs to this computer, and only the owner changes it: there, or with `workstation channel`, which writes the file of settings that no agent can write and has a running Core read it again. `workstation update` in a terminal goes by it too.
- The code is `install/lifecycle/releases.ts` (what GitHub lists) and `install/lifecycle/release-update.ts` (moving to one). A file that does not have the checksum GitHub gives for it is not used. The checksum comes from the same place as the file, so it finds a damaged download, not a stranger with the rights to this repository.
- Asking GitHub sends nothing about the owner. It needs no sign-in.
- Changing from Dev to Stable never goes to an older version, which might not read the data. The next stable version ends the dev versions.

An app that was installed from its source shows its commit, not the version of its files: it may have more than that release. It is on Dev until the owner chooses, and is offered the first release that holds its commit, also when that is the same commit. From then on it is GitHub's. While there is no release it says so: nothing is built by itself. Until it runs a release, Athena can ask on a card to build a finished commit on this computer (`admin_dev` with update, or with merge and `update: true`); after that both refuse, and a merge reaches the app as the dev version that GitHub makes of it. The owner can still build one by name with `workstation update <branch or commit>`.
