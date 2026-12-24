# The app and its parts

Workstation is one package: Core, the page, the Node they run on and the command `workstation`, with one version. Everything the owner looks at is a way to talk with Core: the browser version, the terminal (`workstation chat`), a desktop app, a phone. Core needs none of them, and each can be closed while it works on.

This page is what the desktop app, an installer or any other program goes by. The code is `pack/`, `lifecycle/` and `cli/workstation.ts` in Core, and `apps/desktop`.

## The package

`node apps/core/src/cli/pack.ts --to <folder> --commit <commit> --file` makes it from source whose packages are installed and whose page is built: a folder, one file `workstation-<version>-<platform>-<arch>.tar.gz`, and its SHA-256 in `<file>.sha256`. It runs wherever it is put and needs nothing installed first, on Linux with bubblewrap for the [fence](safety.md).

| In it                                              | What it is                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------- |
| `package.json`                                     | What it is: `format`, `version`, `protocol`, `commit`, `platform`, `arch`, and `release` when it was published |
| `bin/workstation`, `bin/node`                      | The command, and the Node it runs on. `bin/workstation run` is Core           |
| `core/`                                            | Core and the programs apart from it, as JavaScript                            |
| `apps/web/dist/`                                   | The page, which Core serves                                                   |
| `apps/core/`, `packages/`, `skills/`, `studios/`   | The source, which studios are built with and Core reads files from            |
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

`install.sh` does this from a terminal ([Installing and updating](installing.md#installing)). The desktop app does it on its first screen when it was made as an installer: `core.json` beside its program holds the package's `url`, `sha256` and `size`. That is a file apart from the desktop app itself, because the package names the app's checksum and the installer the package's, and two files cannot each hold the other's. Once Workstation runs, the installer puts the desktop app that belongs to it in its place, and goes over to that one.

Both files are in every [release](releases.md). From the source it is `node apps/core/src/cli/workstation.ts install`, which brings no desktop app; `workstation desktop install` then builds that of the same commit.

## The command, for a program

With `--json` each line it prints is an object. Steps are `{"step":"download","done":1048576,"total":90000000}`; the last line is `{"ok":true,…}` or `{"ok":false,"error":"…"}`, and the exit code says the same. `update` and `back` end with `detail` in place of `error`. A question to the owner is answered with `--yes`, which a program passes on only after asking them.

| Command                                              | What it gives                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `workstation status --json`                          | `protocol`; `core`, `web` and `desktop`: installed, running, process, memory in MB; `addresses` |
| `workstation start --json`                           | `core`, Core's address, once it answers; also when it ran already                      |
| `workstation login --for desktop --json`             | `url`, a link that signs the desktop app in, once and within 5 minutes                 |
| `workstation web on` or `off`                        | The browser version                                                                    |
| `workstation desktop open [route]`, `close`, `install`, `remove` | The desktop app                                                            |
| `workstation update --json`, `back --json`           | Moves every part to the newest version, or the one from before                         |
| `workstation channel [stable or dev] --json`          | `channel`, which versions the owner gets; with a name it changes that                 |
| `workstation try [branch] --yes --json`, `keep --json` | Moves every part to a version on trial, and keeps it. `back` then needs `--yes` too  |

`try`, `keep`, `preview` and `update <commit>` are only there where the app was installed from its source.

`start`, `stop`, `status`, `update`, `channel`, `try`, `keep`, `back` and `desktop` need no running Core. `back` runs the version from before, so that it works when the newest is broken.

Core takes 7431 for every program, and 5173 as well for the browser version. Ask `status` or `start` for the address, and do not write it down.

## A desktop app

Its file is a `.tar.gz` with one folder at its top. In that folder is `part.json`:

```json
{ "name": "desktop", "version": "0.2.0", "protocol": 1, "platform": "linux", "arch": "x64", "program": "workstation-desktop", "icon": "resources/app/icon.png" }
```

A version is one build: two different builds never share one. `program` and `icon`, its picture among the applications, are paths in the folder.

The one in `apps/desktop` is Electron, with one window on the page Core serves. It has nothing of the page in it, so the two cannot differ. Tauri held 15 to 50 MB less on the owner's computer, scrolled less smoothly and took twice the processor while answers came in; they chose Electron. From source whose packages are installed and whose page is built, all three files are made in this order:

```sh
node apps/desktop/scripts/pack.ts --to <folder>
node apps/core/src/cli/pack.ts --to <folder>/workstation --commit <commit> --file --desktop <the app's file>
node apps/desktop/scripts/pack.ts --to <another folder> --core <the package's file>
```

`--desktop-url` and `--core-url` say where each will be got from; without them it is the file made here.

- **Opening.** The command starts `program --open`, with `--route=/…` for a page in the app and `--address=http://…` for another Workstation on this computer, such as a preview, and `WORKSTATION_HOME` in its environment. A start while it runs hands these to the one that runs, brings its window to the front and ends. The command passes on only addresses that are in `status`' `addresses`; the app checks again and opens nothing else. A window for another address has storage of its own.
- **Saying that it runs.** Once it is open it writes `app/desktop/running.json`, `{ "pid": …, "version": … }`, and removes it when it ends. The process with that number must be a program in the app's own folder, or it does not count.
- **Starting Core.** When it is opened and Core does not run, it runs `workstation start`, as its button does. Core that stops while its page is open stays stopped: the owner may have stopped it, or an update is at work. While an update runs, `start` refuses.
- **Closing.** SIGTERM asks it to end: it keeps what is typed and quits without a question, as it does when its last window closes. Nothing of it stays, and Core runs on. After 8 seconds it is ended.
- **Signing in.** It runs `workstation login --for desktop --json` and opens the link in its window, which gives it a session of its own. That goes on when the browser version is off, and when Core starts again. When Core answers 401 to the page, or 409 as it asks for its key (`/api/session/page`), it does the same once more. A 403 is not a reason: Core also says that to refuse one thing, and signing in loads the page anew. After the owner signs out it waits for them to ask. No browser can claim that kind of sign-in: only who reads the owner token gets such a link, and agents cannot.
- **What it keeps** goes in `core/desktop/`, all of it, because its cookies are a sign-in. It opens no debugging port, and starts with none of Chromium's or Node's switches ([Safety](safety.md#the-desktop-app)).
- **Versions.** The app and Core each state `protocol`. When they differ, the command says which is older and does not open it, and the app says the same when it finds out itself.
- **Updates.** `workstation update` puts the new version beside the one that runs and moves `current`. The app watches that link, says that a new version is ready, and starts again only when the owner chooses. The one from before stays until the next update, and one that is still open as long as it is, so `back` brings both back. Until the owner opens it again, the older app shows the newer page: so the page takes what was added to the bridge as something the app may not have.

A missing or broken desktop app is never an error for Core.

A release's package says where its desktop app is, which `workstation update` fetches when one is installed. An update to a commit builds both from the source: Core first, and once that runs the desktop app of the same commit, if one is installed (`lifecycle/desktop-build.ts`). When that fails, Core is as new as it is, the command says so, and the next update tries again. The first build of each version of Electron downloads about 120 MB, which is kept in `app/from-source/store/electron`. The app's file stays with the version it belongs to, about as much again.

### Its window

- **Before there is a page** it shows its own first screen: Install when there is no Workstation, Start when it is stopped, and what is wrong with what to do. When Core goes away while the page is open the same screen comes after 15 seconds, and the page comes back by itself with Core.
- **Keys** a browser would keep for itself reach the page, as commands like any other (`app/window-commands.ts` in the page): a new conversation, the next and the one before, closing what is in front. They exist only in the desktop app.
- **The page knows the app** through `window.workstationDesktop` (`src/bridge.ts`), which tells the app's version and has three switches: use the graphics card, check spelling, and start again. A preview's page gets no answer from it.
- **Finding text** with Ctrl+F is Chromium's own search, with a bar of the app over the page in the page's colours. The bar is a page of its own, or the search would find what is typed in it, and exists only while it is open.
- **Spelling** is checked when the owner turns on Preferences › Appearance › Spell check. Suggestions are in the menu of the right mouse button. The dictionary, half a megabyte for a language, comes from Google's servers the first time (`redirector.gvt1.com`), and stays in `core/desktop`. Until then Chromium is given an address where nothing answers, because it gets a dictionary with its first page whatever its switch says. Checking showed no more memory than not checking.
- **Files that were not sent** are lost with the page, so closing or reloading asks first. `workstation desktop close` does not ask: nobody may be there.
- **A preview** opens in a window of its own with a bar that says so, from Open preview in Preferences, by its link that signs in once. Agents wrote that page, so it may ask for nothing: no microphone, notifications, full screen, downloads or second window. Links there open nothing, because an address in the owner's browser can carry away what the page read, and its session can connect to the preview's own address alone: calls between browsers are not requests, and neither is a name that is looked up, so the session's rules do not see them. The app adds Chromium's `Connection-Allowlist` to every answer there and allows no service worker, which could answer without it. What it stores is in memory and goes with the window. When the preview ends, its window says so. A changed page that tries such a call ends, which shows as "The page stopped".
- **The graphics card is off** unless the owner turns it on in Preferences: it costs about 100 MB.

## Memory

Core is on all day and rests most of it, so what it holds then counts. Measured on a copy of real data, 45 conversations, in MB:

| Core                                                           | After its start | A minute after use |
| -------------------------------------------------------------- | --------------- | ------------------ |
| From the source, as TypeScript                                 | not measured    | 192                |
| As one bundle, with building studios in a program of its own   | 143             | 128                |
| And with less memory for Node and the C library                | 107             | 117                |

The last row costs a little time when much is asked at once: reading every conversation took 250 ms of the processor in place of 180, a search 14 ms in place of 6. A long answer costs the same. The settings are in `shared/little-memory.ts`, for Core and for the processes of studios, and what they start does not get them. A test of the package (`pack/pack.test.ts`) fails when Core at rest is over 120.

Studios that nothing needs have no process: [Studios](studios.md#resting). With all of them at rest and no window open, Workstation holds about 80 MB that nothing else shares, or 108 as `ps` counts it. Run from the source it was about 820, most of it the web dev server.

## The browser version

`workstation web off` closes 5173, ends every open line and refuses browsers' sign-ins at Core's own address too. The command, the terminal chat, a desktop app and Core's own looks at a studio's screen go on, because each signed in as what it is. The switch stays as it is after a restart.

Core serves the page itself. A web server apart from it would cost a Node of its own, about 50 MB, to save nothing: files are read when they are asked for.

## Previews

A change is tried beside the Workstation that runs, which makes the preview, serves or starts it, and takes it away. Any folder with Workstation's source will do, such as a worktree.

- **A page.** `workstation preview [folder]`, or Page in Preferences › About, builds the folder's web app inside the fence and serves it from the Core that runs, at a name of its own on the same port. It shows the owner's conversations live. They can read and chat there; everything else is refused by Core ([Safety](safety.md)).
- **A whole copy.** With `--core`, or Whole copy, for a change to Core: a second Workstation on a copy of the data, at `preview.localhost` on a port of its own, with a mark on its page. One that an agent starts has no sign-ins and answers from the scripted model. The owner's has their sign-ins to models and spends from their plans, which it says before it starts. Project folders are the real ones in both.

Both open through a link that works once and signs in by itself. Agents never get that link: `admin_dev` gives them an address in the owner's own Workstation (`#/preview/<id>`), whose page asks Core for the link once the owner is signed in, and goes there. In the desktop app such a link in a conversation opens the preview's window. A preview that nobody has used for half an hour ends, or after twelve hours with its page left open. `core/previews` and the folders of the copies go with it. Pages also end when Core stops; a copy goes on, and Core takes it up again when it starts.

A browser sends a cookie to every port of a host. So each address has a cookie name of its own (`cookieAt` in `auth/auth.ts`), and a sign-in at a second one leaves the first alone.
