# Releases and updates

Every merge into `main` that changes the app becomes a dev version, by itself. A stable version is made by hand, from the newest dev version, once that proved itself. Workstation looks for new versions every hour, and the owner clicks Update. The one who develops Workstation gets it from GitHub like everyone else, on the Dev channel. [Installing and updating](installing.md) has the whole way at a glance.

## From a commit to an update

1. Work happens on a branch, in [Workstation Dev](../development.md#workstation-dev). It has no version: it is live code.
2. A merge into `main` starts `.github/workflows/release.yml`. It works out the version and the notes from the commits with [git-cliff](https://git-cliff.org), builds the files, starts what it built once, and publishes a pre-release, such as `0.2.0-dev.5`.
3. Workstation on the Dev channel says that there is an update. Its notes are under What's new. Update fetches the package, checks and tries it, makes a backup, and restarts into it once running answers have ended. A version that does not run well is left again by itself.
4. When the newest dev version has proved itself, the owner tells Athena, who asks on a card (`admin_release`, `lifecycle/stable.ts`): patch, minor or major, with the one that the commits call for named. Their choice starts Release on GitHub. It can be started by hand there too (Actions, Release, Run workflow). The same commit is built again as the stable version, and every channel gets it.

Nobody writes a version number or a changelog by hand, and `main` gets no commits from releases. Tags hold the versions. Every package in the repository says `0.0.0`, which stands for no version and is shown nowhere; the workflow writes the version into all of them before it builds. They are parts of one app and are not published to npm.

## Versions

They follow [Semantic Versioning](https://semver.org). `cliff.toml` holds the rules below that go by the commits, and the workflow counts the dev versions. `git cliff --unreleased` shows the notes that the next dev version would have, on any checkout with the tags.

- The commits since the last stable version decide which one the dev versions lead to: a fix raises the last number, a feature the middle one. A breaking change (`!`, or `BREAKING CHANGE:`) raises the first number, or the middle one before 1.0.
- A dev version is that version with a count: `0.2.0-dev.1`, `0.2.0-dev.2`, then `0.2.0`. When the first feature comes after dev versions of a fix, the count begins again, at `0.3.0-dev.1` after `0.2.1-dev.4`.
- For the stable version the owner chooses the number that goes up. `suggested`, on GitHub, takes the one that the dev versions have. One that is lower than the newest dev version is refused, since whoever has that would never be offered it. So after `0.2.0-dev.5` it can be `0.2.0` or `1.0.0`, and not `0.1.1`.
- A stable version is always made of the newest dev version. One that is named and is not the newest is refused: a newer one came since it was tried.
- When only `docs`, `test`, `ci`, `chore` and `style` commits came since the last release, there is no new one.
- Merges close together can share a dev version: one is made at a time, and of those that wait only the newest.

## The changelog

It is the list of [releases on GitHub](https://github.com/HYP3R00T/workstation/releases), and What's new in the app; `CHANGELOG.md` only leads there. The notes come from the subjects of `feat`, `fix` and `perf` commits and of breaking ones, so a subject says what changes for the owner. They begin with what the release newly allows, from the `Allows:` lines ([Development](../development.md#hooks-and-ci)). A dev version's notes hold what came since the release before it; a stable version's hold everything since the last stable one. After several dev versions the app shows the notes of each that was missed.

pi, whose releases this follows, has entries written by hand under `[Unreleased]` in a file for each package, and a script on a developer's computer that raises the version, commits, tags and pushes. [Changesets](https://changesets.dev) keeps such entries in files of their own and raises versions through a pull request; it is made for packages that are published apart. Here `main` changes only through pull requests, many agents work side by side and everything has one version, so the commits say it already.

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

- **The Stable or Dev switch** at the top of Preferences › About says which releases count. It belongs to this computer, and only the owner changes it: there, or with `workstation channel`, which writes the file of settings that no agent can write and has a running Core read it again. `workstation update` in a terminal goes by it too.
- The code is `lifecycle/releases.ts` (what GitHub lists) and `lifecycle/release-update.ts` (moving to one). A file that does not have the checksum GitHub gives for it is not used. The checksum comes from the same place as the file, so it finds a damaged download, not a stranger with the rights to this repository.
- Asking GitHub sends nothing about the owner. It needs no sign-in.
- Changing from Dev to Stable never goes to an older version, which might not read the data. The next stable version ends the dev versions.

An app that was installed from its source shows its commit and no version. It is on Dev until the owner chooses, and is offered the first release that holds its commit, also when that is the same commit. From then on it is GitHub's. While there is no release it says so: nothing is built by itself. Until it runs a release, Athena can ask on a card to build a finished commit on this computer (`admin_dev`, or `admin_merge` with `update: true`); after that both refuse, and a merge reaches the app as the dev version that GitHub makes of it. The owner can still build one by name with `workstation update <branch or commit>`, or [try one](data-and-settings.md#trying-a-version).
