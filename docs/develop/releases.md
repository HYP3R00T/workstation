---
title: Releases and versions
description: How notes become a changelog, a merge a dev version and that a stable one, and what the workflows do.
order: 21
---

Every merge into `main` that brings a note becomes a dev version, by itself. A stable version is made when the owner says so, from the newest dev version, once that proved itself. Workstation looks for new versions every hour, and the owner clicks Update. The one who develops Workstation gets it from GitHub like everyone else, on the Dev channel. What the owner sees of it is in [Updates](../look-up/updating.md).

## From a commit to an update

1. Work happens on `dev`, in [Workstation Dev](development.md#workstation-dev). A change that someone who uses Workstation would notice gets a [note](#notes) in the same commit.
2. Right before the merge the notes become the next dev version, such as `0.2.0-dev.16`, in one commit: `node apps/core/src/cli/raise-version.ts`. It has [Changesets](https://changesets.dev) raise the version and write `CHANGELOG.md`, and gives every package the same number. Athena's merge does it by itself.
3. The merge into `main` starts `.github/workflows/release.yml`. It reads the version from the files. When no release has it, it takes the notes from `CHANGELOG.md`, has the files built and started once, the desktop app too, on an invisible desktop with all of its tests, and publishes them as a pre-release. When one has it, there is nothing to do.
4. Workstation on the Dev channel says that there is an update. Its notes are under What's new. Update fetches the package and its desktop app, checks and tries it, and once running answers have ended makes a backup and restarts into it. A version that does not run well is left again by itself.
5. When the newest dev version has proved itself, it is made [stable](#a-stable-version), and every channel gets it.

The files say what was released: `main` has the version of its newest dev release, and every tag has its own. So a tag is all it takes to go back to a version. All packages have one version, and the structure test holds them to it: they are built into one app, and apart nobody could say which of them fit together. They use each other as `workspace:*`, which becomes that exact version when one is packed for npm. None is published there yet.

## Notes

A note is a small file in `.changeset`, which [Changesets](https://changesets.dev) makes. It always names the root package, `workstation`:

```sh
pnpm changeset --minor workstation -m "A studio can play sound."
```

- **What to write.** One or two sentences in plain words: what someone can do now, or no longer runs into. No names of files or code. When agents, studios or programs may do something new, the note says so too.
- **When.** For what is noticed. Clean-ups, tests and documentation get none, and a merge without notes makes no release.
- **`minor` or `patch`.** `minor` for something new, `patch` for the rest. Before 1.0.0 a change that breaks something is `minor` too. `major` is refused, so that no note makes 1.0.0 by accident (`notesIn` in `raise-version.ts`), and the owner decides when to lift that.
- **How long they stay.** A dev version takes a note into the changelog and moves the file to `.changeset/pre`, since the stable version gathers them all. That one deletes them. So what lies directly in `.changeset` has no version yet. `pre.json` says that dev versions are made, and stays.

## A stable version

It is made on `dev`, like any other version:

1. `dev` has nothing that the newest dev version lacks. When it does, that becomes a dev version first and is tried, also when it is a clean-up without a note: give that one a short note.
2. `node apps/core/src/cli/raise-version.ts stable`, after `git fetch --tags`, gathers all notes since the last stable version under the new number, and commits nothing yet.
3. That part of `CHANGELOG.md` is [written anew](#how-a-stable-version-reads), and the parts of the dev versions below it are taken out.
4. All of it is committed as `chore: version <version>`.
5. `admin_dev` with release shows the owner that text on a card (`install/lifecycle/stable.ts`), always. Their yes is for that commit, and merges it into `main`. The workflow then releases it as it does a dev version.

The commit has to reach `main`: were it only under a tag, the next dev version would be lower than the stable one. A merge without that yes refuses it. The checks refuse a stable version that differs from the newest dev version in more than the `package.json` files, `CHANGELOG.md` and `.changeset`.

### Dev mode

Changesets calls it [prerelease mode](https://changesets.dev/guide/prereleases). It is always on, and `.changeset/pre.json` says so: `changeset pre enter dev` wrote it once. `dev` is the only tag, and it never changes.

Only making a stable version leaves it. `raise-version.ts stable` runs `changeset pre exit`, `changeset version` and `changeset pre enter dev`, one after the other, and all of it goes into the one commit of that version. So `main` is never outside dev mode. Athena runs that command on `dev` when the owner asks for a stable version, which publishes nothing. The owner's yes on the card comes after it, and only that merges the commit and so releases it.

Nobody runs these three by hand. When the command stops halfway, nothing is committed yet. Take its changes back and run it again:

```sh
git restore .changeset CHANGELOG.md '*package.json'
```

The check Version fails when `pre.json` is missing or says anything else, and no version is made then.

### How a stable version reads

It is for someone who comes from the last stable version, to the point. `### New features` comes first: a few bullets, each with a bold name, what it does for them, and a link to its page on the website. Then come `### Added`, `### Changed` and `### Fixed` with short lines, and none of these that would be empty. Small notes are put together, and what mattered only between two dev versions is left out.

```md
### New features

- **Studios**: a screen of your own for one kind of work, which an agent builds with you. See [Studios](https://workstation.hyperoot.dev/docs/build/studios/).

### Fixed

- An answer that fails says why, and what to do next.
```

## The workflows

`release.yml` decides on the version and publishes. What is published is built by a workflow of its own, which gets the version and the commit, and keeps its files for `release.yml`: `release-computer.yml` makes those for computers, `release-android.yml` the APK for phones. Packages on npm would get another one beside them.

The APK takes about a quarter of an hour, so computers do not wait for it: it is added to the release when it is done, and one that fails leaves the release as it is. A dev version has an APK only when `apps/android` or `packages/protocol` changed since the last release that has one; a stable version always has. There is none while the repository lacks the secrets `ANDROID_KEYSTORE` and `ANDROID_KEYSTORE_PASSWORD`, since a phone takes an update only with the same signature.

`changeset publish` is not used: it is for npm, where nothing is published, and every package is private. Should one go there later, its first release has to be a stable one. npm gives the first version of a new package its `latest` tag, also when that is a dev version.

## Versions

They follow [Semantic Versioning](https://semver.org), and Changesets finds the next one from the notes. `install/lifecycle/raise-version.ts` runs it, and `--check` in the check Version finds what Changesets does not.

- Dev versions count on: `0.2.0-dev.16`, `0.2.0-dev.17`. After the stable `0.2.0` they go on at `0.2.1-dev.0` when the first note is a `patch`, and at `0.3.0-dev.0` when it is a `minor`. A `minor` that comes later raises that and counts on: `0.3.0-dev.1` after `0.2.1-dev.0`.
- A pull request fails the check Version when it has notes that no version has yet, or when it put notes into a version that is out already. Then `main` is merged into it, with the changelog and the numbers of `main`, its own notes go from `.changeset/pre` back to `.changeset`, and it gets its next version.
- Releases are made one at a time, and of those that wait only the newest. A version that never came out, for that or because a check failed, keeps its part of the changelog. The next release tells of it too.

## The changelog

[`CHANGELOG.md`](../../CHANGELOG.md) is the changelog. A release on GitHub has its version's part of it, after the warning that Workstation is an alpha, and What's new in the app shows the same. A dev version's part holds what came since the one before it, as Changesets writes it; a stable version's holds everything since the last stable one. Once a stable version is made, the file has only stable versions until the next dev one, and what each dev version brought stays on its release. After several dev versions the app shows the notes of each that was missed. A release without its part in the file fails.

## What a release has

| File                                               | What it is                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| `workstation-<version>-linux-x64.tar.gz`           | [The package](parts.md#the-package). It names the desktop app of the same version |
| `workstation-desktop-<version>-linux-x64.tar.gz`   | The desktop app                                                                   |
| `workstation-installer-<version>-linux-x64.tar.gz` | The desktop app as the download for a computer without Workstation                |
| `workstation-<version>-android.apk`                | The phone app, when it changed                                                    |
| `release.json`                                     | Its version, its commit, and the commits it holds                                 |
| `SHA256SUMS`                                       | The checksums of these, but for the APK, which is added after them                |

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
