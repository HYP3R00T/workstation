# Releases and updates

Every merge into `main` that changes the app becomes a beta. A beta that proved itself becomes the stable version. Workstation looks for new versions every hour, and the owner clicks Update. The one who develops Workstation gets it in the same way as everyone else, on the Beta channel, or stays with versions built from the code. [Installing and updating](installing.md) has the whole way at a glance.

## From a commit to an update

1. Work happens on a branch, in a worktree of its own when several go side by side. It can be looked at in a [preview](parts.md#previews), or lived with as a [trial](data-and-settings.md#trying-a-version), before it is on `main`.
2. A merge into `main` starts `.github/workflows/release.yml`. It works out the version and the notes from the commits, builds the files, starts what it built once, and publishes a pre-release.
3. Workstation on the Beta channel says that there is an update. Its notes are under What's new. Update fetches the package, checks and tries it, makes a backup, and restarts into it once running answers have ended. A version that does not run well is left again by itself.
4. When a beta has proved itself, the owner tells Athena, who asks on a card (`admin_release`, `lifecycle/stable.ts`). Their yes starts Release on GitHub for the beta that the card named. It can be started by hand there too (Actions, Release, Run workflow), with that beta's version or none for the newest. The same commit is built again as the stable version, and every channel gets it.

Nobody writes a version number or a changelog by hand, and `main` gets no commits from releases. Tags hold the versions; `package.json` in the repository keeps `0.1.0`, and the build writes the real one into every package before it begins (`scripts/release.ts stamp`). All packages have the same version. They are parts of one app and are not published to npm.

## Versions

`scripts/release.ts plan` says what the next release would be, on any checkout with the tags.

- The commits since the last stable version decide what the next one is: a fix raises the last number, a feature the middle one. A breaking change (`!`, or `BREAKING CHANGE:`) raises the first number, or the middle one before 1.0.
- A beta is that version with a count: `0.2.0-beta.1`, `0.2.0-beta.2`, then `0.2.0`. When the first feature comes after betas of a fix, the count begins again, at `0.3.0-beta.1` after `0.2.1-beta.4`.
- When only `docs`, `test`, `ci`, `chore` and `style` commits came since the last release, there is no new one.
- Merges close together can share a beta: one is made at a time, and of those that wait only the newest.

## The changelog

It is the list of [releases on GitHub](https://github.com/HYP3R00T/workstation/releases), and What's new in the app. The notes come from the subjects of `feat`, `fix` and `perf` commits and of breaking ones, so a subject says what changes for the owner. They begin with what the release newly allows, from the `Allows:` lines ([Development](../development.md#hooks-and-ci)). A beta's notes hold what came since the release before it; a stable version's hold everything since the last stable one. After several betas the app shows the notes of each that was missed.

pi, whose releases this follows, has entries written by hand under `[Unreleased]` in a file for each package, and a script on a developer's computer that raises the version, commits, tags and pushes. Here `main` changes only through pull requests and many agents work side by side, so a file that all of them write would conflict, and a release would need a pull request of its own.

## What a release has

| File                                               | What it is                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| `workstation-<version>-linux-x64.tar.gz`           | [The package](parts.md#the-package). It names the desktop app of the same version |
| `workstation-desktop-<version>-linux-x64.tar.gz`   | The desktop app                                                                   |
| `workstation-installer-<version>-linux-x64.tar.gz` | The desktop app as the download for a computer without Workstation                |
| `release.json`                                     | Its version, its commit, and the commits it holds                                 |
| `SHA256SUMS`                                       | The checksums of these                                                            |

It is published as a draft first, so nobody is offered one that has only some of its files. The job that builds may only read the repository; the one that publishes runs nothing of what was built.

Nothing is published while the repository variable `PUBLISH_RELEASES` is not `true`. The files are then built and checked all the same, and not kept: anyone with a GitHub account could download what a run of a public repository keeps. A pull request that changes how releases are made does that too.

## What a release leaves out

Core offers the sign-ins that pi's library has. Anthropic lets no other product offer the sign-in with a Claude plan, open source or not, and whatever library is underneath. So Workstation has none, in a release or built from the source (`withKeyOnly` in `providers/host.ts`): Claude works there with an API key, and a plan that was signed in to before is not used. A Claude plan is used through the [Claude Code installed on the computer](claude-code.md). The Google AI Ultra plan is in neither, since pi's library leaves it out: Google approves each app's own client.

## In the app

- **Preferences › About › Updates you get** is Stable or Beta, and From the code where Workstation was installed from its source, which begins with that. It belongs to this computer, and only the owner changes it: there, or with `workstation channel`, which writes the file of settings that no agent can write and has a running Core read it again. `workstation update` in a terminal goes by it too.
- The code is `lifecycle/releases.ts` (what GitHub lists) and `lifecycle/release-update.ts` (moving to one). A file that does not have the checksum GitHub gives for it is not used. The checksum comes from the same place as the file, so it finds a damaged download, not a stranger with the rights to this repository.
- Asking GitHub sends nothing about the owner. It needs no sign-in.
- A version that was built here from source has a commit and no version of its own. It is behind a release when that holds its commit and more. So a merge that also updates the app (`admin_merge` with `update: true`) is up to date when the beta of the same merge comes, and gets the next one.
- With From the code, and while the chosen channel has no release, an app that was built here follows the branch of its source, `main`, and Update builds the new version on this computer. For a channel without a release About says so. Going back from a release to From the code builds that commit here, also when it is the same one. Such a version is counted from the commits (`lifecycle/source-version.ts`): `0.2.0-dev.352` is the 352nd commit since the last stable version, on the way to 0.2.0. What's new has the same notes that a release would have. `workstation update <branch or commit>` builds from the source at any time.
- Changing from Beta to Stable never goes to an older version, which might not read the data. The next stable version ends the betas.
