---
title: How safety is held
description: What no agent can reach or do, how the code holds that, and what it does not stop.
order: 12
---

How to use it: [Safety](../look-up/safety.md). This page is about how it is made.

An agent works as the owner: it can read their files, change their projects, use their sign-ins to GitHub, and reach the network. What it must not be able to do is answer for them. A yes on a card, a switch in Preferences and a message written in the app count as the owner's own word, so anything that lets a program act as the owner's browser undoes every other protection.

## The fence

Every program Core starts for an agent, a hook, a widget or a studio runs inside a fence: shell commands in front and in the background, studios' processes with what they start, the agents' browser, and also what Core itself starts on files an agent can change: git and gh, because a repository's settings can name a program to run, `rtk`, the checks of an update or a merge, and the script behind `admin_dev`. The fence is [bubblewrap](https://github.com/containers/bubblewrap), which gives the program its own view of the disk. It lives in `apps/core/src/safety/fence`.

**Why it is there.** An agent's program runs on the owner's account. Without the fence it could read the owner token, sign in with it as the owner's browser does, and say yes to its own card.

**Why it has no switch.** Core tries the fence once when it starts, and uses it wherever it works. There is nothing to choose, and a switch would be one more thing for an agent to get at. The switch for the home folder, below, is another one: it widens what agents can change, and the fence stays, with Core's files and keys closed.

**How to see it.** While it holds, the interface does not show it. Without it Core still starts and agents still work, unprotected ([What it does not stop](#what-it-does-not-stop)), so the status bar says No protection until it is there, and Preferences › System says why and what to run. Each start of Core also writes one line in `~/.workstation/logs/core.log`: `agents run inside the fence`, or a warning, `agents run without a fence, so they could answer for you`, with the reason.

**On Ubuntu 23.10 and later** AppArmor keeps user namespaces from programs, and bubblewrap needs them. The rule stays: Ubuntu's own profile for bubblewrap (`bwrap-userns-restrict`, in the package `apparmor-profiles`) allows them to it alone. The installers try bubblewrap before they install and name the commands, and so does Core (`safety/fence/try.ts`, with the words in `packages/protocol/src/computer/fence-help.ts`). That profile lets nothing inside the fence make a namespace of its own, so a program with a sandbox of its own, such as the agents' browser, may not start there. The desktop app's page has Chromium's sandbox, which needs the same: `workstation desktop open` says so where the app cannot open, and names the profile that the app brings along for its own folder (`apps/desktop/scripts/apparmor-profile`). The app never runs without the sandbox.

**What is not in it.** Core itself, Claude Code itself, and the MCP servers, plugins and hooks the owner added to Claude Code ([Reach](claude-code.md#reach)). A plugin's hook that rewrites commands can take the fence off there ([Abilities](abilities.md#hooks)). The commands Claude Code runs for an agent are in it.

Inside, what is there to read is as usual, except as listed here. What can be changed is in the next section.

- **Core's keys and records are not there:** the owner token, browser sessions, sign-ins to models, the secrets and their key, the yeses, the logs and Core's backups, all in `~/.workstation`, and the conversation store in `state/`.
- **The settings can only be read.** Agents change a setting with the admin tools, which refuse what is the owner's to change.
- **The installed app can only be read,** with its Node, its older versions, the link to the one that runs and the desktop app. It is apart from the folder Workstation is developed in ([The installed app](data-and-settings.md#the-installed-app)).
- **Browsers' profiles are empty,** since they hold the sign-in to Workstation.
- **Only the devices work needs are there** (`safety/fence/devices.ts`): those every program expects, such as `/dev/null`, terminals of its own, and the graphics cards for computing and drawing. The camera, the microphones, the owner's terminals, disks and what makes a virtual keyboard or mouse are not, and neither is a device that is plugged in later. The file tools open no device at all.
- **Sound can be played and not recorded.** The sound server runs outside and does everything for everyone who reaches it: it records, shows the camera, and loads modules, one of which opens it to the network. So its own sockets are not there. Programs find one of Core's, where each command passes a filter and only what playing needs goes on (`safety/fence/sound-filter.ts`). The filter is a process that runs only while something plays.
- **Nothing else can be asked to run a program outside:** the desktop and its launchers, systemd, Docker, Podman, tmux, Herdr, the ssh server systemd keeps for this computer itself, a browser that is open, and `sudo`. The desktop bus passes through a filter (`xdg-dbus-proxy`) that lets only the keyring and notifications through, because git and gh keep their sign-ins in the keyring.
- **Core and other programs outside cannot be looked into** with a debugger or through `/proc`.

Core notes where it runs in two places. `~/.workstation/core.json` is for any program to read. A program that then sends the owner token there, or stops that process, goes by `core/running.json`, which agents cannot reach: a read-only file stays read-only for a program only until Core writes it anew.

The programs Core starts outside it (bubblewrap itself and the filters for the bus and for sound, systemd, `at`, `ps`, tar, `tail`, `mkfifo`, the file manager, the file picker, git for Core's own history and for add-ons, and `gh` for a stable release and for a studio's sign-in) are taken only from folders that the owner's account cannot change, by their full path (`system-programs.ts`). Core's PATH begins with folders of the owner's, such as `~/.local/bin`, which an agent can write in once the owner opens them, and a program left there under one of those names would otherwise run with everything the owner has.

Some are started by their name all the same, from wherever `PATH` finds them. Herdr, editors and terminals are the owner's own and often lie in the home folder; one the system has comes first, but for Herdr. An update from the source asks pnpm where it lies, as mise puts it in the home folder too. Until the owner opens such a folder, no agent can leave a program there ([What agents can change](#what-agents-can-change)).

When a command fails for one of these reasons, its output says so.

The file tools run in Core itself, so they are guarded there (`guard.ts`, `models/engine/fenced-env.ts`): the file is opened first and then checked where it really is, so a link that changes in between leads nowhere. The same guard holds for what Core reads from a place an agent can write, such as a skill, an `AGENTS.md`, a new file in a branch or a studio's code while it is built. And what Core writes to use a moment later, such as an add-on it fetched, is never in `/tmp`, where agents could change it or put a link in its way: it goes in `~/.workstation/staging`, which they can only read (`staged` in `guard.ts`). A studio's stylesheet cannot name a Tailwind plugin, which would be a script running in Core.

## What agents can change

The whole disk is there to read only, except these places (`safety/fence/reach.ts`):

- **Workstation's own working folders:** `~/Workstation`, without its settings and `state/`, and in `~/.workstation` the studios with their saves and the scratch folders.
- **The projects' folders,** with their worktrees and a git folder that lies elsewhere.
- **Temporary folders,** and a short list of what everyday tools write: `~/.cache`, the caches of npm, pnpm, Bun, Cargo and Go, what mise notes in `~/.local/state/mise`, and `~/.ssh/known_hosts`. It was checked by running git, gh, mise, pnpm, npm, uv, prek and pi with the rest of the home folder closed. The caches of Bun, Cargo and Go are on it because a project's sandbox has them too, and were not measured.

So an agent cannot leave a program or a setting elsewhere in the home folder that starts later outside the fence, and Core makes nothing there to prevent it. What these places leave open is under What it does not stop.

Adding a folder to a project lets agents change it for good, so an agent can only propose it: the owner says yes on a card that names the folder, also when the switch below is on. No card comes for a folder that agents may change for good already, such as one inside a project's folder. The folders the owner gave Athena to make projects in open nothing by themselves.

A folder counts as the place it was when the owner added it. Refused as a project's folder are the home folder and what is above it, and a folder that holds the installed app, Core's own files, browsers' profiles or keys (`~/.ssh`, `~/.gnupg`, the keyring, `~/.config/gh`, Claude Code's `~/.claude`), also through a link. When a link stands in a folder's place later, the folder is closed until the owner adds it again, and a command cannot move a folder that is open away while it runs.

For another file or folder an agent asks on a card, with `ask_to_change` (`agent/builtins/change`). What it meets first is an error that names this tool. The card names the place and shows the agent's reason in its own words. It says so when what is changed there can start programs outside the fence, as with `~/.bashrc` or `~/.config/hypr`: a yes to one of those trusts the agent with more than the file. The same line comes up when the owner adds such a folder to a project themselves.

- **A yes holds for that place in that conversation, for a day,** and for its helpers, workers and background commands. The day is there because Athena's conversation has no end. The conversation's panel lists the places under Folders, and there the owner takes a yes back. The next command then has it no more, but one that is running keeps it until it ends. A project that is added is the lasting yes.
- **Helpers and workers cannot ask.** They are refused, and say so in their report.
- **When nobody is there, the card waits,** also in work that a schedule started. Hooks, widgets, MCP servers and studios have no conversation, so no yes reaches them.
- **Some places are never asked for:** the home folder as a whole, Core's own files, the installed app, keys, and what the owner's own account cannot change.
- **A file that was allowed alone is written in place.** A command that puts a new file where the old one was, such as `sed -i`, needs its folder.

**The switch.** With Agents may change my whole home folder on (Preferences, System), agents change anything in the home folder without asking. It is off until the owner turns it on, and applies to the next command. Nothing outside the home folder opens, and Core's own files, the installed app, browsers' profiles and keys stay closed. No agent, studio, hook, widget or add-on can turn it: Core takes it only from a sign-in that may answer cards, keeps it with its own files, and writes each change in the record with what gave it.

What it costs: an agent can then change a start file, a program in `~/.local/bin` or a setting of the desktop, and what starts from there runs outside the fence with all that the owner can do. Such a program could answer a card. So with the switch on, or after a yes to a start file, cards hold back an agent that makes mistakes, and not one that means harm.

It does not touch a project with a sandbox of its own, nor a studio's process: both keep to what they were given. An agent that a studio writes to is held as any other agent.

What runs without a conversation has the first list of places and nothing more, also with the switch on: hooks, widgets' commands, MCP servers, tools from files, and the git that Core runs. Some of them come from other people, and nobody sees what they write. A studio has only what it asked for, and never what starts programs outside the fence, such as `~/.config/hypr` or `~/.bashrc`, when that lies in a folder it was given (`safety/fence/starts.ts`).

`safety/fence/reach.test.ts` tries each way in, in a home folder made for the test.

A merge with `admin_dev` runs from the installed app, with its script and its Node. The script itself is outside the fence; git, gh and the checks of what it merges run inside, where they can change the repository they merge in, temporary folders and caches, and nothing else. A yes to a merge with the update is for the commit on the card: the update does not follow when the merge holds anything else. An update runs what it builds inside the fence too, where that can write only to its own new version (`install/lifecycle/update.ts`).

`apps/core/src/safety/fence/fence.test.ts` tries each of these as an attack, `install/lifecycle/update.test.ts` the installed app, and `planted.test.ts` what an agent leaves for Core to pick up.

## Installing

What comes into Workstation itself waits for a yes on a card that says what it is: an add-on, an MCP server, a tool, a hook. A program for the whole computer needs `sudo`, which the fence does not have, so only the owner can install one. In a project's sandbox nothing lands outside the project's own folders and caches.

A program in the owner's home folder, such as with `npm install --global` or `mise install`, is a change there like any other, so an agent cannot install one by itself. What is left is a package in a project's folder, which is ordinary work.

## The desktop app

The desktop app holds a sign-in as a browser does, and it is a program that can be started with switches. So:

- **What it keeps is out of agents' reach,** in `core/desktop`: its cookies, and the socket on which a second start speaks to the one that runs. The app moves that socket out of `/tmp` itself.
- **It is started with `--open` and `--route`, and with nothing else.** Anything else ends it before it opens a window or a port. What would make Node of it, or open its inspector by a signal or a variable, is taken out of the program (Electron's fuses).
- **The page is a page:** in Chromium's sandbox, without Node, and with the few calls of `src/bridge.ts`, which the app answers only to the top frame of the owner's own Workstation.
- **It loads from Core's address alone.** Links to other sites open in the owner's browser, and every other request is refused, another port of this computer included. Chromium itself asks Google for one thing, a dictionary, and only when the owner turned on Spell check.

An agent can start the app, but inside the fence it finds no sign-in and does not reach the window that is open. `apps/desktop/e2e/agents-reach.test.ts` tries these on the packed app, and `reach.test.ts` and `arguments.test.ts` the rules.

## Workstation Dev

[Workstation Dev](development.md#workstation-dev) runs code that agents wrote and nobody has checked yet, so its programs are inside the fence. There they can write to `~/.workstation-dev`, and not to the code, the installed Workstation or the owner's folder, and Core's keys of the installed one are not there. Without a fence it does not start.

The process manager that starts them (`pitchfork.toml`) is in there with them. Whoever reaches its socket can have it start any program, so outside the fence it would be a way out for every agent. The socket is in `~/.workstation-dev/logs`, which no agent sees. `install/dev/places.ts` makes this fence, for the tasks in `mise.toml` and for `admin_dev` alike, and `install/dev/places.test.ts` tries it.

Its page signs in whoever opens it, so every program on this computer can use it: read what is in it, spend from a provider that is connected in it, answer its cards, switch on what its agents may change, and have commands run through it. That gets a program no further than Dev itself, because the fence is round Dev as a whole and no setting in it moves that. There `~/.workstation-dev` is all that can be changed. The caches and `/tmp` that other commands in the fence may change are folders of its own in there, so an agent in a project's sandbox does not get to them through Dev either. What Dev can read is what an agent outside a sandbox can read, which is more than a sandbox shows. So nothing that matters belongs in Dev, and it is stopped when work in a sandbox must not see the rest of the home folder. Other computers do not reach it. A website that is open in the same browser can neither read the data in it nor change anything, since Core refuses other sites there as everywhere. It can read the code of the page, which Vite gives to any studio's frame. A key in the shell's environment is not used: Dev has only the providers connected in it, and none after a reset.

Its desktop app (`install/dev/window.ts`) is code in development too, so it runs in the fence, with two ways out:

- **The screen.** A program that reaches it could type a yes of the owner's in another window. So Dev's Core and page server, through which any program can run commands, can only read the app and the command it runs, cannot see what it keeps, and have no way to the screen themselves. The code of the app has it: opening Dev's app trusts that code as far as typing and looking go.
- **Links,** for signing in to a provider. The app writes an address in a pipe that those two cannot see, and a program outside the fence opens it in the owner's browser: web and mail addresses, and nothing else.

It has a name of its own, `dev.localhost`, because a browser would send the installed one's cookie to every port of `127.0.0.1`. Its switch, `--dev`, is refused in the installed app and on the usual machine folder, `~/.workstation`.

## A project's sandbox

The fence lets a project's agents read the owner's other files and change the other projects. A project can ask for more with Run in a sandbox, in its settings (`safety/fence/sandbox.ts`). It goes over the fence, is bubblewrap's work too, and goes by the folder something runs in. So it holds commands, background commands, hooks, tools from files, MCP servers, the agents' browser and the git that Core runs there, and the file tools follow the same rule.

- **It can change** the project's folders with their worktrees and git folder, the project's scratch folder, and a `/tmp` of its own.
- **Tool caches are the project's own** (`~/.cache`, npm, pnpm's store, Cargo, Go, Bun), kept in `~/.workstation/sandbox`. Something left in one cannot run in another project or for the owner. The price is that a project downloads its packages once more.
- **The rest that lies open in the home folder, and other disks, are not there.** Hidden folders can be read, since tools, their settings and sign-ins are in them.
- **Other programs are not there** to see or stop, and what a command started ends with it.
- **When it stops something, the output says so** and tells the agent to ask. The prompt has one line about it.
- **Only the owner switches it** or changes the folders of a project that has it. Where it cannot be made, the switch is refused, and work in a project that has it does not run.

### Its network

The network is on, off, or open to named sites only (`safety/fence/network.ts`). Off or limited, the project's work has a network of its own with nothing in it, which its commands and browser share. A program that ignores the limit reaches nothing, and no name is looked up. The one way out is a proxy in Core, which passes on what goes to a named site and refuses a name that leads back to this computer. Common tools (git over https, gh, curl, npm, pnpm, uv, Go, Node) use it by themselves. What Core fetches itself for the work follows the list at each step, also where a site leads on to another: `web_fetch`, the search for MCP servers, and MCP servers at an address with their sign-in (`fetchFor`). Web search needs an open network. A page that is open in the browser when the limits change, by the agent or by the owner, is closed before the agent's next look. A server started in there is offered on this computer under the same port.

What the limit cannot do:

- **Judge what is sent.** The proxy sees which site is asked for, not what goes there. A site that takes uploads, such as github.com with the owner's sign-in, can take anything.
- **Tell sites behind one address apart.** A network that serves many sites may pass a request on to another of them.
- **Hold back the model.** What the agent reads goes to the model's provider.
- **Serve every program.** One that knows no proxy, such as git over ssh, does not work with named sites.

### What the sandbox leaves open

- **What can be read, when the network is on:** hidden folders hold sign-ins.
- **What the project's own files do later outside.** A git hook, a `package.json` script or a build file runs with everything when the owner runs it in their terminal.
- **Other agents.** One in a sandbox can still ask Athena for something, who works outside it.
- **MCP servers at a web address,** which run elsewhere, and commands that ran before the switch.
- **A folder in two projects** has the sandbox for both when one asks for it.

`safety/fence/sandbox.test.ts` and `network.test.ts` try to get out, in a home folder made for the test.

## Another computer

`run_there` runs a command on another computer that the owner added in Preferences, Tools (`computer/computers/there.sh`). It is ssh and rsync, started inside the fence and the project's sandbox. A new one is switched off. Each run asks on a card, except in a project whose settings name that computer: that is a standing yes to send it the project's files and to run any command there.

- **What goes there:** the folder the agent works in, without `.git`, `.env` files and what `.gitignore` names. A file with a secret in it that git knows goes too. Outside git the whole folder goes. The saved secrets, the sign-ins to models and Core's environment stay here, and neither the ssh agent nor a port is passed on. Nothing listens on this computer.
- **What comes back:** only the paths the agent named, inside its folder, and no link that leads out of it. A file that was changed here meanwhile is left as it is, and the agent is told.
- **When it ends:** the other side ends the command when the connection closes, or after 90 seconds without a sign of life. So Stop, a time limit, Core's end or a closed laptop ends it there. On Linux this finds also what left the command's group; elsewhere such a program can stay.
- **A changed address:** when the name leads to another computer than on the day it was switched on, nothing runs until the owner switches it on again.

What is not protected: there is no fence there. The command can do all that the owner's account can do on that computer, use its network, and read what other work left there. The copies stay until the owner deletes them. Nor is this a wall around ssh itself: outside a project with a limited network, an agent's shell can use the owner's ssh keys as they can, with or without this tool. Because that computer has its own network, `run_there` refuses where the project's is off or limited.

`agent/builtins/computers/computers.test.ts` runs it against an ssh server made for the test.

## A studio

A studio's process runs in a sandbox of its own, made from what its `studio.json` asks for (`apps/studios/exchange/asks.ts`). It is stricter than a project's: of the owner's home folder only these are there.

- **Its own code** to read, and its data folder to change. Core builds its code elsewhere, where a link the studio plants cannot lead Core's writing.
- **The folders it named**, to read or to change.
- **The sites it named**, through the same proxy as a project's. One that names none has no network at all.
- **What the programs it named keep under their own name**, such as `~/.config/ffmpeg`. The keyring stays shut. For `gh`, Core hands over `gh`'s own sign-in alone, and asks only a `gh` that is installed system-wide for it.
- **The programs themselves**, and Workstation's code, to read.
- **The speakers**, for one that asks for `sound`, through the same filter as every program in the fence. Recording, from a microphone or from what plays, is a request of its own (`microphone`): a yes to playing is none to that. No request opens the camera or the screen.

It does not get Core's environment, where keys may be. Its build cannot take in files from elsewhere either. What it was refused on the network is among its errors.

The owner sees what it asks for beside its switch, and a yes is to exactly that. The yes is kept with Core's own records on this computer.

What a studio takes from another it asks for in the same way, and a yes to one studio is no yes for what it then does with that: a studio with the network could send on what it reads from another.

What this leaves open: `programs` does not stop it from running another program of the system, which reaches no more than it does. A program that is named gives the studio its sign-in, to use for anything. A studio with `asksAgents` can write to agents that are not held to its limits; Run in a sandbox in its project's settings limits those. Where the computer cannot make a sandbox, a studio runs without one, and the list says so.

## The page

The app's page can do all the owner can, so code that agents wrote never runs in it. A studio's screens, widgets and cards, an agent's HTML, artifacts and the owner's own widgets each run in a sandboxed frame with an origin of its own, without the sign-in and without a network, and ask the app for what they may have ([Studios](studios.md), [Widgets](widgets.md)). A click or key counts only while the person is really pressing something.

A browser sends the sign-in's cookie to every port of the computer, so also to a page an agent serves. The cookie alone only reads: changes need a key that stays with the page that signed in ([Core and its protocol](core-and-protocol.md)).

## Other devices

Core listens on this computer alone and refuses every other name, until the owner opens a way in for their other devices ([On a phone](parts.md#on-a-phone)). A device that is signed in can do what the owner can, answers on cards included. So for both ways:

- **Each is off until the owner turns it on,** on the page Connect a device or with the command. The switches are where no agent reaches, and turning one off ends its open lines at once.
- **Being able to reach Core is not being let in.** A device signs in with a code that works once and for five minutes, or with digits that the owner compares.
- **A code from the window is the owner's yes,** since only a window that may give it makes one, and it goes in the record. A code from the terminal is not: a program can run the command. The phone that uses it waits for Allow in a window, also when none is open.
- **The owner token does not work there,** and the sign-in's cookie is sent over https only.
- **A stolen cookie stays short-lived.** The 30 days start anew only with the page's key, also when the app only looks.

By Tailscale:

- **Who reaches that name is the private network's to say.**
- **It is not for the internet.** Tailscale marks what comes from there (Funnel), and Core refuses it. Core does not share anything at an address that has Funnel on. Another tunnel may not mark it: use none that is open to everyone.

On the home network others may be there too, so:

- **Everything is encrypted.** The phone has the pin of this computer's key from the QR code, so another computer cannot stand in for it. A browser on another computer has no pin, and warns once that it does not know the certificate: whoever is on the network at that moment could stand in between. Tailscale has no such gap.
- **The app takes that one key at home and no other.** It never trusts a certificate just because it is there, and the pin counts for the computer's own home addresses only. A studio's page follows the same rule. When the router gives the computer another address, the app looks for it by the pin, and sends the sign-in only to the one that has the key.
- **A link cannot connect a phone by itself.** The app asks first when a link opens it, and says which computer it would leave.
- **Only this network's devices get a word in.** A connection from an address that is not private, or that came by another network of the computer's, is dropped before anything is read. A request has to name one of the computer's own addresses there, so no web page elsewhere can be led to it by its name (DNS rebinding).
- **A neighbour cannot get in the owner's way.** Attempts are counted for each device by itself, and connections too. Asking with digits works only while the page Connect a device is open, so nobody fills the owner's window with requests.
- **The key stays with Core,** in `~/.workstation/core`, which no agent reads.
- **What is left:** others on the network can see that Workstation is there, and what this computer is called.

A lost phone is signed out in Preferences, Connect a device, and removed from the private network.

## The cards

A program or address that the owner connects to Claude Code runs outside the fence with their rights, or gets what agents send it. Connect says which before it is added, and only the owner can add one ([Connections](claude-code.md#connections)).

An agent that needs something switched on, or a password or key, asks on a card, and its call waits (`apps/core/src/agent/builtins/agree.ts`).

- **A yes is a click on that card.** `switch_ability`, `studios` and `make` name the one thing and where it applies, and act on what the card showed, also when it changed meanwhile. Athena may pass on what the owner wrote for an ordinary question, never for one of these. A helper cannot ask: it is refused, and says so in its report.
- **The owner token alone gives no yes.** A program that can read it signs in to talk and to look. Of what changes something it may ask for what `FOR_PROGRAMS` lists (`http/owner-only.ts`), and a route made later is refused until it is listed: answers on cards, permissions of studios, tools, hooks, widgets and computers, settings, secrets, sign-ins, updates and restores are the owner's. The look an agent takes at a studio's screen has such a sign-in too, so nothing it presses there is a yes.
- **A new sign-in waits.** While a window that may answer is open, a new browser or desktop app may only do what a program may, until the owner presses Allow in that window: New sign-in at its foot, or Preferences, Connect a device. With no such window open there is nobody to ask, so it may answer, until one opens. A program always waits, and `workstation chat` asks when a card comes up in it. The check is one, `ownersYes` (`http/router.ts`), and `Auth.mayAnswer` says for whom it holds.
- **A browser can ask to be signed in.** It shows a code of six digits, and so does every window that may give the owner's yes, with Allow and Refuse. Anything on this computer can ask, a program of an agent's too, and can call itself any browser, so the code is what tells the owner's own request from another: Allow is right only when the browser in front of them shows it. The notice takes no focus and no key, three requests wait at most, and each ends after five minutes. The secret that collects the sign-in stays with who asked, and the yes is in the record. What is left is an owner who presses Allow without looking.
- **What a program writes for the owner approves nothing.** Agents see it as theirs with `via="program"`. It asks for work, and no merge, no answer and no quoted request goes by it.
- **A secret has a card of its own** (`ask_secret`), which no other question can look like. Core takes what was typed out of the answer before the answer goes anywhere, and puts it in the secret store or a studio's setting. The agent learns the name. Tool results have secrets taken out before a hook or a model reads them.

## Spending

Limits in Preferences, Models & providers hold what models cost: dollars per day and per month for paid keys, and the share of a subscription after which work without the owner stops. All are off until the owner sets them, and no agent can change them.

- **One meter.** `models/usage/spending.ts` wraps the models once, so conversations, helpers, summaries, pictures, decisions and what studios ask all count.
- **Work waits, nothing fails.** Each request of a conversation asks first (`conversation/usage/spending.ts`). At a limit it waits until the limit starts over, is raised, or the owner lets it go on. The Inbox and the conversation say so. What Core and studios ask on their own is turned away, and so is a picture or a decision.
- **The owner's own message goes through** after one question. That covers the answer to it and the helpers that answer waits for, not what goes on after it.
- **A yes is worth the limit once more,** so there is always a next stop, also for an answer that runs all night.

What this leaves open: costs come from list prices, and a model without a price counts as nothing. A request already on its way ends, so spending can go a little over. A summary of a conversation counts but does not wait. A paid service that a tool, a studio or an MCP server uses with a key of its own is not seen. A provider says how much of a plan is used only with its answers, for every app on that plan. A wait that is cut off by more restarts than Retries allows ends as a failure, to be continued.

## The record

Activity has every tool call of an agent, under the answer that made it: the command or the arguments, in which conversation, whose message it answers, how it ended, and the owner's yes that let it. Calls that were refused are in it too, and a call that did not come to its end keeps why ([Answers and history](answers-and-history.md)). So are the steps of helpers inside Claude Code, the runs of hooks and of widgets' commands, the starts of studios, and what the owner answered, allowed, took back or changed in Preferences and in what a project may do (`base/storage/run-record.ts`). What belongs to no answer is in the page's last row, "Outside any answer". The search and Failed go through both.

- **It is only added to.** It lies among Core's own files, which the fence keeps from every program an agent starts, and nothing in Core changes a line that is written, but for counting what a widget or hook does over and over.
- **It cannot be flooded.** It keeps 200,000 lines. Beyond that the oldest go from whoever filled it most, and never a yes.
- **It holds no secrets.** They are taken out as they are of tool results.
- **An answer on a card says what gave it:** the desktop app, a browser, the phone or a terminal, with the public ID of its sign-in and when that was made, never its secret. The answered card shows it too. For an answer Athena passed on from a message, it says that.
- **A yes to a file keeps the file's text,** so it shows what was agreed to after the file changed.

What this leaves open: without bubblewrap the fence is not there, and an agent's command could change the file. What a command starts in turn, and what a studio does within its limits, is not listed by itself. The owner's own work in the terminal panel is not in it.

## What it does not stop

- **A program that runs on the owner's account outside the fence,** such as a coding agent in a terminal, or a script the owner starts. The page and the desktop app are the owner's own programs, and whatever has the same rights can do what they do. It could copy the desktop app's sign-in from `core/desktop` and take its page's key, press keys and the mouse, change the file of sign-ins and start Core again, or close every window and then sign in as a browser. It can also start an update or restore a backup with the command `workstation`, as the owner does in their terminal. Making a yes from the owner token alone takes that much more on purpose now, and what is left behind is a sign-in in the list and on the answer. What does stop such a program is the fence, or an account of its own.
- **An agent changing code that runs outside the fence later.** Everything here is a file of the owner's that agents can write:
  - What an update brings. It is code agents wrote, and once it runs it has everything Core has. That is why only the owner's yes starts one, on a card that names the commit and its changes. The card says first what they newly allow, in the words of the commits, and which of them change what holds agents without saying it. An agent wrote those words, so they help the owner to ask and prove nothing. An agent's command cannot write to the app's folder, and Update in the interface goes through the check that a card's answer does (`ownersYes`, `http/router.ts`).
  - Workstation's development folder, for whoever runs its scripts there by hand or starts Core from it, as `mise run dev:core` does. What that starts runs inside the fence, but the script that starts it does not. `workstation` starts nothing from there.
  - **What a project's folder holds that the owner runs or links to,** such as start files kept in a repository, a theme for the desktop, or its scripts and git hooks.
  - **Caches.** A tool that keeps programs in its cache, such as `npx`, `uv` or prek, runs them for the owner too. What mise notes is open as well, so an agent could mark a project's mise settings as trusted.
- **A command that is still running from before** Workstation Dev starts for the first time, or before the owner's folder is first made: it does not have those behind the fence yet.
- **Other sign-ins of the owner's.** Agents can use git, gh and the keyring, which is what makes them useful.
- **What the graphics card and the bus still give.** A program on the graphics card shares it with the desktop, and rests on the driver to keep the two apart. The keyring gives any program in the fence every password in it, and notifications can be shown that look like another program's.
- **Harm that needs no yes,** such as deleting a project's files or stopping Core.
- **A computer without bubblewrap,** with it only in a folder of the owner's, or where the system forbids it. Programs run without the fence there and can change every file; only the file tools keep to the places above. The status bar says so, and an installer stops before it installs. Without `xdg-dbus-proxy` the fence stands, and the keyring cannot be reached inside it.
- **X11 programs** on a desktop where the X server listens on an abstract socket.
