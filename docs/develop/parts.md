---
title: The app and its parts
description: The package, the command for a program, the desktop app, the phone, and how an open page gets a new version.
order: 20
---

How to use it: [Install Workstation](../start/install.md), [The workstation command](../look-up/command.md) and [On your phone](../use/phone.md). This page is about how it is made.

Workstation is one package: Core, the page, the Node they run on and the command `workstation`, with one version. Everything the owner looks at is a way to talk with Core: the browser version, the terminal (`workstation chat`), a desktop app, a phone. Core needs none of them, and each can be closed while it works on.

This page is what the desktop app, an installer or any other program goes by. The code is `install/pack/`, `install/lifecycle/` and `cli/workstation.ts` in Core, and `apps/desktop`.

## The package

`node apps/core/src/cli/pack.ts --to <folder> --commit <commit> --file` makes it from source whose packages are installed and whose page is built: a folder, one file `workstation-<version>-<platform>-<arch>.tar.gz`, and its SHA-256 in `<file>.sha256`. It runs wherever it is put and needs nothing installed first, on Linux with bubblewrap for the [fence](safety.md).

| In it                                              | What it is                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------- |
| `package.json`                                     | What it is: `format`, `version`, `protocol`, `commit`, `platform`, `arch`, and `release` when it was published |
| `bin/workstation`, `bin/node`                      | The command, and the Node it runs on. `bin/workstation run` is Core           |
| `core/`                                            | Core and the programs apart from it, as JavaScript                            |
| `apps/web/dist/`                                   | The page, which Core serves                                                   |
| `apps/core/`, `packages/`, `skills/`               | The source, which studios are built with and Core reads files from            |
| `node_modules/`, `licences.json`                   | The packages with compiled parts; what everything is made of                  |

`format` is 1. It goes up when something in this table moves. `desktop` in `package.json`, when the package was made with one (`--desktop <file>`), says which desktop app belongs with this version: `{ version, protocol, url, sha256 }`, where `url` is `https:`, or `file:` for one built here.

## Where it is installed

| Place                                   | What it is                                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------- |
| `~/.local/bin/workstation`              | The command, one small file                                                           |
| `~/.workstation/app/versions/<commit>/` | Finished versions, each a whole package; one that was published is in `<version>/`    |
| `~/.workstation/app/current`, `previous`| Links to the version that runs and the one from before                                |
| `~/.workstation/app/from-source/`       | What building new versions needs: pnpm, its packages, the commits fetched             |
| `~/.workstation/app/desktop/`           | The desktop app: `versions/<version>/`, `current`, and `running.json` while it runs   |
| `~/.workstation/core/desktop/`          | What the desktop app keeps, its sign-in among it                                      |
| `~/.local/share/applications/workstation.desktop` | The desktop app among the computer's applications: it runs `workstation desktop open` |

Agents can read `app/` and change nothing in it, nor the command or the entry among the applications, and cannot see `core/` at all. With `WORKSTATION_HOME` set, all of it is in that folder instead, the command (`app/workstation`) and the entry (`app/workstation.desktop`) too.

## Install Core

A program that finds no command there installs it like this:

1. Get the package's file for this system, and check its SHA-256 against the one that came with the program itself, not one from the same address.
2. Unpack it into a new empty folder.
3. Run `<folder>/bin/workstation install --json` and read a line for each step. It copies the package into place, tries it on an empty home, writes the command and starts Core. It also takes `--desktop` (get the desktop app too), `--web` (turn the browser version on; on a new computer a package leaves it off), `--dev` (get the dev versions from then on) and `--no-start`.
4. Delete the folder.

`scripts/install.sh` does this from a terminal ([Install Workstation](../start/install.md)). The desktop app does it on its first screen when it was made as an installer: `core.json` beside its program holds the package's `url`, `sha256` and `size`. That is a file apart from the desktop app itself, because the package names the app's checksum and the installer the package's, and two files cannot each hold the other's. Once Workstation runs, the installer puts the desktop app that belongs to it in its place, and goes over to that one.

Both files are in every [release](releases.md). From the source it is `node apps/core/src/cli/workstation.ts install`, which brings no desktop app; `workstation desktop install` then builds that of the same commit.

### As a .deb or .rpm

These hold the desktop app made as an installer, in `/opt/Workstation`, with an entry among the applications, the AppArmor profile and the names of the packages it needs. electron-builder only wraps the folder that `pack.ts --core` made (`--prepackaged`), as `apps/desktop/electron-builder.yml` says:

```sh
pnpm --filter @workstation/desktop exec electron-builder --linux --prepackaged <folder>/workstation-desktop-x64 --publish never
```

Opened for the first time, the app installs Core and its own copy in the home folder, as above. From then on that copy is the one that opens, and `workstation update` moves it; electron-builder's own updater is not used. The package's entry is called `workstation.desktop` like the one Core writes, so the owner's stands in its place and there are never two.

## The command, for a program

With `--json` each line it prints is an object. Steps are `{"step":"download","done":1048576,"total":90000000}`; the last line is `{"ok":true,…}` or `{"ok":false,"error":"…"}`, and the exit code says the same. `update` and `back` end with `detail` in place of `error`. A question to the owner is answered with `--yes`, which a program passes on only after asking them.

| Command                                              | What it gives                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `workstation status --json`                          | `protocol`; `core`, `web` and `desktop`: installed, running, process, memory in MB; `updating: true` while an update runs, which stops Core for a moment |
| `workstation start --json`                           | `core`, Core's address, once it answers; also when it ran already                      |
| `workstation login --for desktop --json`             | `url`, a link that signs the desktop app in, once and within 5 minutes                 |
| `workstation web on` or `off`                        | The browser version                                                                    |
| `workstation phone`, `phone home on` or `off`, `phone off`, `phone <https address>` | Connects a phone by a QR code, over Tailscale, the home network or both (`cli/phone.ts`). With `--json` it asks nothing, and gives the link and how both ways stand |
| `workstation desktop open [route]`, `close`, `install`, `remove` | The desktop app                                                            |
| `workstation update --json`, `back --json`           | Moves every part to the newest version, or the one from before                         |
| `workstation channel [stable or dev] --json`          | `channel`, which versions the owner gets; with a name it changes that                 |
| `workstation report --json`                          | `text`, what helps to find a problem, and `form`, the address of the form for it       |

`update <commit>` is only there where the app was installed from its source.

`start`, `stop`, `status`, `update`, `channel`, `back`, `report` and `desktop` need no running Core. `back` runs the version from before, so that it works when the newest is broken.

Core takes 7431 for every program, and 5173 as well for the browser version. Ask `status` or `start` for the address, and do not write it down.

## A desktop app

Its file is a `.tar.gz` with one folder at its top. In that folder is `part.json`:

```json
{ "name": "desktop", "version": "0.2.0", "protocol": 1, "platform": "linux", "arch": "x64", "program": "workstation-desktop", "icon": "resources/app/icon.png" }
```

A version is one build: two different builds never share one. `program` and `icon`, its picture among the applications, are paths in the folder.

The one in `apps/desktop` is Electron, with one window on the page Core serves. It has nothing of the page in it, so the two cannot differ. From source whose packages are installed and whose page is built, all three files are made in this order:

```sh
node apps/desktop/scripts/pack.ts --to <folder>
node apps/core/src/cli/pack.ts --to <folder>/workstation --commit <commit> --file --desktop <the app's file>
node apps/desktop/scripts/pack.ts --to <folder> --core <the package's file>
```

The last one makes the app's folder anew, with Core's address in it. `--from <address>`, for the last two, is where the file they name will be; without it that is the file made here.

- **Opening.** The command starts `program --open`, with `--route=/…` for a page in the app, and `WORKSTATION_HOME` in its environment. A start while it runs hands these to the one that runs, brings its window to the front and ends. The app takes no other argument.
- **Saying that it runs.** Once it is open it writes `app/desktop/running.json`, `{ "pid": …, "version": … }`, and removes it when it ends. The process with that number must be a program in the app's own folder, or it does not count.
- **Starting Core.** When it is opened and Core does not run, it runs `workstation start`, as its button does. Core that stops while its page is open stays stopped: the owner may have stopped it. While an update runs, `start` refuses, and the app waits for the end of it.
- **What an update brings.** `workstation update` moves the parts that are installed and adds none: an app that was left out or removed stays away, and the browser version stays off.
- **Closing.** SIGTERM asks it to end: it keeps what is typed and quits without a question, as it does when its last window closes. Nothing of it stays, and Core runs on. After 8 seconds it is ended.
- **Signing in.** It runs `workstation login --for desktop --json` and opens the link in its window, which gives it a session of its own. That goes on when the browser version is off, and when Core starts again. When Core answers 401 to the page, or 409 as it asks for its key (`/api/session/page`), it does the same once more. A 403 is not a reason: Core also says that to refuse one thing, and signing in loads the page anew. After the owner signs out it waits for them to ask. No browser can claim that kind of sign-in: only who reads the owner token gets such a link, and agents cannot.
- **What it did** is in `logs/desktop.log`, 256 KB and one file before it, without page addresses, sign-in links and secrets (`src/log.ts`).
- **It waits 20 seconds** for `status` and `login`, and then says so. An install, an update and a start may take longer.
- **What it keeps** goes in `core/desktop/`, all of it, because its cookies are a sign-in. It opens no debugging port, and starts with none of Chromium's or Node's switches ([Safety](safety.md#the-desktop-app)).
- **Versions.** The app and Core each state `protocol`. When they differ, the command says which is older and does not open it, and the app says the same when it finds out itself.
- **Updates.** `workstation update` gets the app that the new version names before it stops Core, and puts it beside the one that runs. Once the new Core is healthy it only moves `current`. When the app does not come, Core is updated all the same and the outcome says so. The app watches that link and opens again by itself, at the same place, as soon as nothing gets lost by it ([below](#a-page-that-is-open)). That is the one change the owner sees: it brings the new page too. Until then the page says so, with Restart. The one from before stays until the next update, and one that is still open as long as it is, so `back` brings both back. Until the owner opens it again, the older app shows the newer page: so the page takes what was added to the bridge as something the app may not have.

A missing or broken desktop app is never an error for Core.

A release's package says where its desktop app is, which `workstation update` fetches when one is installed. An update to a commit builds both from the source: Core first, and once that runs the desktop app of the same commit, if one is installed (`install/lifecycle/desktop-build.ts`). When that fails, Core is as new as it is, the command says so, and the next update tries again. The first build of each version of Electron downloads about 120 MB, which is kept in `app/from-source/store/electron`. The app's file stays with the version it belongs to, about as much again.

### Its window

- **Before there is a page** it shows its own first screen: Install when there is no Workstation, Start when it is stopped, and what is wrong with what to do. When Core goes away while the page is open the same screen comes after 15 seconds, and the page comes back by itself with Core. During an update it says Updating Workstation instead, with nothing to press, also when the app is opened just then. It waits for the end of the update, and then opens the new app or the page, or says that Workstation is stopped when the update left it so. After 15 minutes it stops waiting.
- **Keys** a browser would keep for itself reach the page, as commands like any other (`app/window-commands.ts` in the page): a new conversation, the next and the one before, closing what is in front. They exist only in the desktop app.
- **The page knows the app** through `window.workstationDesktop` (`src/bridge.ts`), which tells the app's version and has three switches: use the graphics card, check spelling, and start again.
- **Finding text** with Ctrl+F is Chromium's own search, with a bar of the app over the page in the page's colours. The bar is a page of its own, or the search would find what is typed in it, and exists only while it is open.
- **Spelling** is checked when the owner turns on Preferences › Behaviour › Spell check. Suggestions are in the menu of the right mouse button. The dictionary, half a megabyte for a language, comes from Google's servers the first time (`redirector.gvt1.com`), and stays in `core/desktop`. Until then Chromium is given an address where nothing answers, because it gets a dictionary with its first page whatever its switch says. Checking showed no more memory than not checking.
- **The middle mouse button scrolls**, as on Windows: click it, move the mouse, click again. Chromium leaves this off on Linux, where that button pastes the selected text, so the app turns on its `MiddleClickAutoscroll`. In a text field the button still pastes and does not scroll; left to itself, Chromium does both there, and pastes a second time with the click that ends it (`src/scrolling/in-each-frame.ts`). In a frame with nothing to scroll, such as a card on Home, Chromium does nothing, so there the app scrolls the page around it itself, as fast as Chromium would (`src/scrolling/scroll-around.ts`). Links and terminal tabs keep what a middle click does on them.
- **What is typed or attached and not sent** is kept ([Drafts](ui-conventions.md#drafts)), so closing or reloading does not ask. It does only for a file that the browser had no room to keep. `workstation desktop close` never asks: nobody may be there.
- **The graphics card draws the window** unless the owner turns it off in Preferences. Without it the processor draws every frame, at most 60 a second whatever the screen can show, and a maximized Home reached 34 of them while scrolling. It costs about 100 MB, which smooth scrolling is worth.

## Memory

Core is on all day and rests most of it, so what it holds then counts. Measured on a copy of real data, 45 conversations, in MB:

| Core                                                           | After its start | A minute after use |
| -------------------------------------------------------------- | --------------- | ------------------ |
| From the source, as TypeScript                                 | not measured    | 192                |
| As one bundle, with building studios in a program of its own   | 143             | 128                |
| And with less memory for Node and the C library                | 107             | 117                |

The last row costs a little time when much is asked at once: reading every conversation took 250 ms of the processor in place of 180, a search 14 ms in place of 6. A long answer costs the same. The settings are in `base/shared/little-memory.ts`, for Core and for the processes of studios, and what they start does not get them. A test of the package (`install/pack/pack.test.ts`) fails when Core at rest is over 120.

Studios that nothing needs have no process: [Studios](studios.md#resting). With all of them at rest and no window open, Workstation holds about 80 MB that nothing else shares, or 108 as `ps` counts it. Run from the source it was about 820, most of it the web dev server.

## The browser version

`workstation web off` closes 5173, ends every open line and refuses browsers' sign-ins at Core's own address too. The command, the terminal chat, a desktop app and Core's own looks at a studio's screen go on, because each signed in as what it is. The switch stays as it is after a restart.

Core serves the page itself. A web server apart from it would cost a Node of its own, about 50 MB, to save nothing: files are read when they are asked for.

## On a phone

Core listens on this computer alone until the owner opens one of two ways in, on the page Connect a device or with `workstation phone`. Both ask the same code (`http/connect.ts`), and both can be on at once:

- **Tailscale** hands on what the owner's own devices ask, wherever they are. Core looks at how Tailscale stands (`computer/machine/tailscale.ts`), says in plain words what is missing, and has it share port 443 of the computer's address there with Core (`tailscale serve`). When something else is shared at that address, Core leaves it alone and says so. Core then answers to that one name (`base/storage/phone-address.ts`). An address of another private network can be given by hand: `workstation phone <https address>`.
- **The home network** needs nothing else installed. Core answers over https on port 7443, on this computer's own addresses there (`http/home-network.ts`). Workstation Dev takes 7444. No authority vouches for an address at home, so Core makes its own certificate (`safety/auth/certificate.ts`), and a device knows it by its pin, the SHA-256 of the public key. While it is on, Core tells the network that it is there (mDNS, `_workstation._tcp`, with the pin), so that a phone finds it again when the router gives it another address.

A phone connects with one QR code. It holds a link, `https://workstation.hyperoot.dev/connect#…` (`packages/protocol/src/access/connect-link.ts`), with the computer's name, a code that signs in once, the pin, and the addresses of both ways. All of it stands after the `#`, which no browser sends, so the website never sees it. The code of Workstation Dev has `workstation-dev://connect#…` instead, which opens [its own app](development.md#the-android-app-on-a-phone). A signed-in device asks `GET /api/connect/addresses` for where the computer is now.

`workstation phone off` closes both at once. What holds for them is in [Safety](safety.md#other-devices).

### The Android app

`apps/android` is a small app in React Native with Expo, in Android's own Material 3. It has what is needed away from the computer: the projects and what needs the owner, conversations with their questions, and the studios, which it shows as Workstation's page. Settings, terminals and Home's widgets stay on the computer.

- It connects with the QR code (`src/lib/links.ts`), scanned in the app or opened as a link by the camera. A link from outside the app is asked about first. An address that is typed signs in as a browser does: `POST /api/sign-in-asks`, six digits to compare, and Allow on the computer. The cookie and the page key are the app's own, and are not in the phone's backups.
- It takes the home network when the computer is there and Tailscale otherwise (`ways.ts` decides, `way.ts` does it): when it opens, when a network comes or goes, and when the line breaks. The home network has a head start of 1.5 seconds. The sign-in goes along as a cookie for the other address, and a message that got no answer goes out again there. A studio's page that is open keeps its address while that answers.
- What needs Android itself is in a module of its own, `modules/computer`: which certificate counts, the cookies, news of the networks, the search for the computer at home, and the camera that reads the QR code. The app reads it itself, with CameraX and zxing-cpp, which are part of it: nothing is fetched, no service of Google's is asked, and no picture is kept. It asks for the camera when the owner presses Scan the code, and never for the microphone.
- `react-native-webview` has a patch (`patches`), so that a studio's page may show the computer's own certificate. A new version of it needs the patch again: `pnpm patch` there.
- One live line, `GET /api/events`, carries everything, and is closed while the app is not on screen.
- It gives Workstation's page in a studio its page key, and never the studio's own frames.
- It says so when Core speaks another `protocol`.
- It keeps no secrets that would be in the APK, which is public. `release.yml` signs it with the one key that Android ties the app to.

## A page that is open

After an update, or going back, a page that is open in a browser or in the desktop app goes to the version that runs now. Each way to another version starts Core anew, so the page looks when it finds Core again (`state/core/newer-page.ts` in the page): it reads the page Core serves and compares the names of the built files, which change with what is in them. When they differ it reloads, and is at the same place again.

In the desktop app it first waits, for 10 seconds at most, until the update has ended. When the app is new too, that opens again in place of a reload, only once and by the rule below.

It reloads by itself only when nothing gets lost by it (`losesNothing` in `state/drafts/typed.ts`). What stands in the message boxes, with their files, and on question cards is kept and is there again ([Drafts](ui-conventions.md#drafts)). It waits while someone types, while a recording runs or a message with files is on its way, while a dialog is open, while a field elsewhere holds something that was typed in it, and while a studio's screen is open that was clicked or typed in, because only the studio knows what is in there. Until then the status bar says that a reload finishes the update, with a button that does it at once. A reload that did not bring the new page is not tried a second time by itself.

## Cookies and ports

A browser sends a cookie to every port of a host. So each address has a cookie name of its own (`cookieAt` in `safety/auth/auth.ts`), and a sign-in at a second one leaves the first alone.
