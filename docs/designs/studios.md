# Studios

A studio is a folder that adds to Workstation: screens and tools, and also skills, agents, hooks, settings, commands, schedules and models. It is the one format for add-ons, and every part of it is optional. It is loaded like an Obsidian plugin: a folder of code Core runs as it changes. Unlike one, it is held to what it asks for ([Safety](safety.md)). The loader is `apps/core/src/apps/studios`, the web side is `apps/web/src/features/apps/studios`, and a studio is written against the types in `packages/studio-api`.

## On disk

```text
studio.json      id, name, description, api, the programs it needs, and the two parts
core/index.ts    runs in a process of its own: tools, routes, events, storage
web/index.tsx    runs in the web app, in a frame of its own: screens, widgets and tool cards
AGENTS.md        how an agent edits this studio
```

`api` is the version of the studio API the studio is written for, now 1 (`STUDIO_API` in `packages/studio-api`). Core does not run a studio written for another version, and says whether to update the studio or Workstation.

`programs` names the programs the studio runs, such as `ffmpeg`. Core looks for them on its `PATH`, and Preferences and the `studios` tool name those that are not installed. `gh` has to be installed system-wide, because Core asks it for the owner's sign-in outside the fence ([Safety](safety.md#a-studio)): one that mise put in the home folder counts as missing. The studio runs all the same: a program may be for one part of it only.

`folders`, `network`, `programs`, `uses`, `sound`, `microphone` and `asksAgents` say what the studio needs beyond its own code and data (`asks.ts`). Preferences and the agent's card show that in a few words, and it runs after the owner's yes to exactly that. When a new version asks for something else, the old one goes on until the owner agrees. A folder can be the value of a setting: one the owner chooses in Preferences counts as their yes, and one an agent sets waits for it.

A new studio starts as a copy of `apps/core/src/apps/studios/template`: a small list with one tool, one screen, one widget and some tests, which works as it is.

## What it can bring

Beside `core` and `web`, `studio.json` can name these. Each shows up where Workstation's own of its kind are, with the studio's name on it, and goes when the studio is switched off (`brings.ts`).

| Part        | In `studio.json`                                           | Where it goes                                                                                      |
| ----------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `widgets`   | A title, an icon, a size and an Astro file, or the web part draws it | Home and project pages ([Widgets](widgets.md))                                                     |
| `skills`    | A folder with a folder per skill                           | The skills, with their switches                                                                    |
| `agents`    | A folder of agent profiles                                 | The agents, with their switches                                                                    |
| `tools`     | A folder of tools made of a script                         | The tools of every conversation. Each waits for the owner's yes to its file                       |
| `mcp`       | A folder of MCP servers, one JSON file each                | The same: each waits for the owner's yes                                                          |
| `hooks`     | A folder of hook files                                     | The hooks of every conversation. Each is off until the owner switches it on as it is written       |
| `settings`  | Text, number, switch, choice or secret, each with a label  | The studio's menu in Preferences, Studios & widgets. The code reads them with `ctx.settings`                 |
| `commands`  | A title, and a screen to open or a prompt to send          | The command palette                                                                                |
| `schedules` | A title, a prompt and a time or a file to watch            | The schedules, switched off. One that the studio changes is switched off again                     |
| `providers` | An address that speaks OpenAI's format, and its models     | The model providers. One that asks for a key waits for the owner's                                 |

Models of other kinds, for speech and video, it brings in code with `ctx.engines.add` (`engines.ts`, [Sound and video](media.md)): they run in its own process and see only its own key. Switching the studio on only lists them; nothing goes to one before the owner picks it. What one answers is checked, and a price or cost below nothing counts as not known.

A studio can be only these, with no code. It then has no project, no process and no place under Studios. Values of settings are in `studios.json` in the owner's folder; a secret is in the secret store under the studio, so it is masked in every tool result and is in no conversation's shell.

Either part of the code can be left out. Both export `activate(ctx)`. They never talk to each other directly: screens call the studio's routes on Core. A client without screens can still use the Core part, so the real work belongs there.

The web part can also be a web page, `"web": "site/index.html"`. Core packs it with its styles, scripts and pictures into one script (`page.ts`), and it becomes the one screen, with its own look instead of the app's. Its `fetch` is answered by the studio's routes, whose paths may have named parts such as `/items/:id`, so a website keeps its front end and only its server is rewritten. What cannot work in a frame, such as something loaded from the network, is named among the studio's errors.

No studio comes with Workstation: each one is made by the owner and their agents, or added from a folder or a repository. A web part with no screen, only widgets or cards, says `"screens": false`, and is then no place to open. Without a Core part either, it has no project.

Core looks in `studio/` in the owner's folder (`~/Workstation/studio` unless moved), in `~/.workstation/studios`, where studios were kept before, and in the folders added in Preferences, Studios & widgets. It looks again every two seconds, so a studio folder that is added, changed or removed is noticed without a restart, and open pages are told. A `studio.json` that cannot be read is named with the reason, and the studio it broke keeps running as it was. Every studio is off until switched on. Agents have the `studios` tool, on by default, which makes a studio from the template in `studio/`, switches studios on and off, reloads them and reads their errors. A studio the agent made in the same conversation needs no question. Switching on any other waits for the owner's yes, as does one that asks for something; an agent that cannot ask is refused. It can also add a studio kept in another folder, or make one there, which asks too: the studio runs from where it is and stays a repository of its own.

### Folders and removing

Preferences, Studios & widgets lists the folders Core looks in under Folders, each with how many studios it has. `studio/` in the owner's folder is always one of them and cannot be taken off. A folder is searched one level down and no deeper, so a wide one such as the home folder says "No studios" instead of finding those in its projects.

Remove takes a studio off the list (`folders.ts`): it is switched off and its folder is kept under `removed` in `studios.json`. Its files, data, settings, save points, project and the owner's yes stay. The page keeps no list of removed studios: adding the studio's own folder again, or the one round it, brings it back, switched off. What is removed is the folder and not the ID, so the same studio kept elsewhere is found in its place and goes on with the same data. While both are listed, the first is used and the page names the other. One from a link goes aside instead ([From a link](#from-a-link)). An agent can forget a studio kept elsewhere, but not take one off the owner's studio folder, nor make one with the ID of a removed one, which would get its data.

A studio's project keeps its folders when the studio is found in another place, so its agents would go on in the old one. The page then says, beside the switch, where they would work instead, and switching the studio on is the owner's yes to that (`moves.ts`). The new place is the studio's own folder, or the folder round it when the studio itself asks to change that one: a studio in a repository beside its records. It is only offered while the project still has a folder the studio was in, so folders the owner chose are left alone.

The settings a studio declares are behind Settings in its menu, not on the page. Options a person changes in daily use belong on the studio's own screens.

The built-in skill `build-studio` (`skills/build-studio`) teaches an agent the whole way from a wish to a studio that works: what to ask, checking programs, building in small steps, trying it, testing it and handing it over. Its `website.md` is for turning an existing website into one.

`studio_screen` shows an agent a studio's screen as the owner sees it: Core opens it in a headless Chromium with a profile of its own, clicks and fills what the agent names, and returns a picture, the words on the screen and the errors the page logged. The browser signs in with a session that ends with the look. It takes at most a minute, and one look runs at a time. Without Chromium or Chrome on `PATH`, or without a web app to show, the tool says so.

A studio's data is in `data/<id>/` in the owner's folder, never in its code. Its screens can show the videos, sounds and pictures kept there, and those in its project's folders.

## What a studio may reach

- A studio with code has one project of its own, made when it is first switched on. Its conversations are that project's, and its tools are on there. Everywhere else they are off until someone switches them on, for the machine, a project or a conversation, with the switches every tool has. Athena then uses them like her own. An agent does it with the `studios` tool. Switching one off for the machine takes it from the others and leaves it in its own project (`offer.ts`).
- Its process reaches its own code and data, and what the owner agreed to. `ctx.conversations` needs `asksAgents`, since those agents work as any agent in its project does.
- `ctx.conversations.open(key, title)` finds the conversation it opened under that key or makes one. It cannot reach another project's or another studio's.
- What a studio sends has `system` trust: information, never the owner's approval.
- Its routes are under `/api/studios/<id>/api/`, behind the same sign-in.
- Its web part runs in frames: each screen, widget and card on show has one (`StudioFrame.tsx`, and `src/studio-frame` inside it), and a hidden one runs first for every build, to learn what the studio adds. A frame says once that it is there, so each time a studio's screens are loaded they get new frames, and a page that opens loads each build one time, however often it hears of it. One that has drawn nothing after 10 seconds says why, with Retry, and Core's log has the reason. A frame has an origin of its own, no sign-in, no network and no storage that lasts. A studio's screen may fill the whole screen after a press in it, also in the desktop app, where this is all that a frame may ask for (`guard.ts`). It asks the app over a port, and the app answers as the studio: its own routes and actions, and the readings of Workstation listed in `frame-paths.ts`. A picture or video comes from an address with a key that shows that studio's media only.
- A dialog or menu a widget opens stays inside its frame, and the browser's own pop-ups (`alert`, `open`) do nothing.
- `ctx.models.ask` and `ctx.models.decide` ask the owner's background and decision models. The decision falls back to the background model. What they cost counts in Usage under the studio's name.

So a studio cannot do what only the owner may ([Safety](safety.md)). It can still use the owner's files and the network from its Core part.

## On the screen

A studio opens in a box of its own beside the chat of its project ([Tabs and the two sides](ui-conventions.md#tabs-and-the-two-sides)), and draws what it likes there, its own navigation included. Workstation adds no title row, side column or theme to it (`app/tab/SpaceView.tsx`). The gap between the two boxes changes their widths, and the Studio button at the top of the chat opens and closes it.

With the chat closed, the studio has the whole width and a pill lies over it (`app/tab/StudioPill.tsx`), the shortest way to its agent. The text has the pill's whole width, and the buttons and the model are in a row under it. The pill keeps its width, grows in height with the text up to four lines, and says in one line how the agent stands: working, done with the first line of the answer, or what it needs the person for. The line unfolds to the whole answer, folded away until it is asked for, and to the question the agent waits on, which comes unfolded with its choices (`app/tab/PillTalk.tsx`), so that both are read and answered with the studio in sight. It never shows earlier messages: those are in the whole chat. It can be dragged anywhere, goes to the exact middle when let go near it, stays there on this device, and grows away from the edge it is nearest to. The message box in it is the chat's own (`Composer.tsx` with `inside`), so `$` skills, `#` agents, `@` files, `/` commands and pasted files work the same. One button opens the whole chat, another turns on pointing: the next press on any part of the screen picks that part for the next message, so that "change this" needs no description, and turns pointing off again. Another part takes another press on the button. A press without pointing only works the studio, and adds nothing to the message.

The chat and the pill are one conversation and show the same draft, so what was typed and attached goes from one to the other. It is the project's Lead, or another conversation of the project chosen in the overview. In a narrow window the chat and the studio take turns. Where an agent brought the person to the studio with `show`, its own conversation stays. Opening and closing the chat does not load the screen again. The button at the top of the chat does (`app/tab/ReloadStudio.tsx`): it starts the studio afresh from its files, as Preferences does, and says there why it could not.

### Back and forward

A mouse's side buttons and Alt with an arrow go back and forward where the person is (`trail.ts`).

- **In a studio they use**, they go through that studio's pages only, and stop at its first and last. The person uses it from their first press in it, the pill and the chat included, until they go elsewhere. Each studio keeps its own way while the app is open.
- **Everywhere else**, also in a studio that just opened and was not pressed yet, they go through the places of the app. A studio is one of those, whatever screen it shows, so going back past it takes one press. The browser's own arrows always do this.
- **A studio's pages** are its screens (`ctx.open`) and what its page puts in `history`. The browser has one history for the app and its frames, so the frame has a `history` of its own (`src/studio-frame/history.ts`): `pushState`, `replaceState`, `back`, `popstate` and links to a `#` work as in a browser. A studio that only changes what it draws has no pages to go back to.

### Quick to open, and there when you come back

- **The studios used last stay loaded.** On leaving one, its frame moves out of sight instead of closing (`kept-studios.ts`, `KeptStudios.tsx`), so coming back takes a frame or two and finds the scrolling, the typed text and the open row as they were. The browser's `moveBefore` moves a frame without loading it again; where it is missing, studios open and close as before. Three stay besides the one on screen. Preferences, Studios & widgets changes it (`studios.keepLoaded`, none to eight), since each takes the memory of a small web page, about 70 MB. None stays while 90% of the computer's memory is in use.
- **Out of sight a studio is paused.** Its page hears `visibilitychange` as in any browser, and sound and video stop. What it asks later than two seconds after it was left waits, and what happened meanwhile is told once when it is back, so that its process can rest. One that was built anew, switched off, or missed more than 200 events opens anew. It cannot open pages or put text in the message box.
- **The first opening is prepared.** While the pointer is on Studios or on a studio's card, an empty frame is opened out of sight with the shared components in it (`spare-frame.ts`). It belongs to no studio, and goes after a minute. A frame loads only what the studio's code names: React always, `@workstation/ui` and the icons when used.
- **It shows whole.** A screen appears when its first answers are drawn, or after 250 ms, so there is no empty page first. `ctx.api.use` keeps the last answer of each route while the frame lives, shows it at once and reads it anew.
- **Agents measure.** `studio_screen` says for each press when the screen first changed and when it was done, and which of the studio's answers took longer than 100 ms. The skill `build-studio` says what quick means and how a studio is laid out as an app.

Reading a studio's data before its screen opens was left out: the question goes out about 60 ms after the click, and Core cannot know which routes a screen will ask.

## Working together

A tool with `action` is something the person can do too, with the same code: a button on a screen (`ctx.actions.Button`), a call from a screen (`ctx.actions.run`), and a command in the palette when it needs no argument. There is no second list of what the person can do, so an agent is never behind. The line at the foot of the window says what came of it.

A tool's answer is text for the model. It can give the same as `data` beside it, so nothing has to read numbers out of a sentence: its card in the chat gets it, a screen's code reads it with `ctx.actions.data`, and a script or a tool made of steps gets it in place of the text when the tool says its shape in `returns`. Core checks each answer against that shape.

The person points at anything on a screen to say what they mean ([Agents](agents.md)). Its name shows in the pill and over the message box, where they can take it off, and it goes with the next message once; the agent reads the detail in a notice of its own beside the message, as information. A screen tells what is open or selected with `ctx.select({ label, detail })`. That shows nowhere and is not sent by itself: it goes along with a part the person points at, so that the agent knows which item or moment the part belongs to. Leaving the screen clears both.

A button on a screen can have the agent do something in two ways. With `ctx.conversations.send` in the Core part the text goes off at once. With `ctx.openConversation(id, { draft })` in the web part it only waits in the message box, to be changed and sent or not. Which of the two is the studio's choice for each button. At once is the usual one, for a request that is complete as it is and easy to take back or repeat. The box is for a text the person will want to add to, and for work that is long, costly or hard to undo.

A text sent at once stands on the person's side of the conversation, above the answer, with the studio's name under it (`Transcript.tsx`). That is only how it looks. For the agent it stays the studio's message, with `system` trust: agents may have written the studio's code, so its words approve nothing ([Athena and projects](athena-and-projects.md)). A text from the box is the person's own, as they saw it and sent it. So a studio can put one there only in a conversation of its own project, and only by a press in its frame, never while the person types elsewhere. It goes before what is typed there already, of which nothing is lost.

Work from a button stays in conversations of its own, one for each thing it is about, and the coordinator is for talking. So that it knows what was done, its briefing names the newest five that ended in the last week, whoever wrote the last message there: the title, whether it was answered, stopped or failed, and how the answer begins (`conversation/workers/studio-work.ts`). That starts no turn and costs a few lines when the person next writes to it.

An agent opens a screen, or moves it with new `params`, with the `studios` tool's `show`. It happens only in a window that has that conversation or that studio in view, and the chat opens beside it when they were not in the studio yet.

## Data

`ctx.storage` keeps small JSON files. `ctx.db` is a SQLite database, `data.sqlite` in the data folder, made when first used; `ctx.db.migrate` brings its tables up to date. The screens are told of every change to either (the event `data`), and `ctx.api.use(path)` reads a route again then.

Every tool call and every call of a route is a step, and what it changed can be taken back: the line that says what an action did has Undo, Ctrl+Z and Ctrl+Shift+Z work on a studio's screen, and an agent has the `studios` tool's `undo`. For the database, triggers that live only in the studio's connection note the statement that puts each row back, and an update puts back only the columns it changed (`database.ts`, `steps.ts`). A stored file goes back only when nothing changed it since. A tool that changes anything else can return its own `undo`; when that returns a function in turn, the change can be done again. Work a studio does by itself is no step, the newest hundred are kept, and a restart of the studio forgets them. Tables `WITHOUT ROWID` are left out.

Preferences, Studios & widgets saves a studio's data as one file and puts one back, on this computer or another (`data-file.ts`). The old data moves to `.replaced/`, beside the folder of its data. Settings, secrets and the list of its conversations are not in the file. A backup copies the databases whole, also while they are written to.

## Sharing between studios

A studio names under `offers` in its studio.json what others may use of it, and answers each in code with `ctx.offers.add`. Another names under `uses` which offers of which studio it wants, and calls them with `ctx.studios.call`. That is among what it asks for, so the owner agrees once, with the rest, and again when it wants more. An offer that changes data says so, and the one that uses it must ask for that by name (`"change": true`).

Every call goes through Core (`sharing.ts`), which checks both files, so neither studio reaches the other's folder or database. When the data of a used studio changes, the user's code hears of it (`ctx.studios.onChange`) and its screens read their routes again. A call fails with the reason when the other studio is missing, off or slow. What it changed is a step of the studio it changed, and is undone there.

## Jobs

Work that takes longer than a call should is a job (`jobs.ts`): the studio registers its kinds with `ctx.jobs.register` and starts one from a route or a tool, which answers at once. Jobs of one kind run one after another unless the kind says how many may run side by side. Each says how far it is; Activity and the studio's own screens (`ctx.jobs.use`) show that with Stop, and one that ended is a line in Activity.

A job is written down before it runs. When the studio is reloaded, crashes or Core restarts, it runs again with the same arguments and what it last gave to `job.save`. One that was cut off three times without getting further, a clean stop not counted, has failed. "Stop everything" stops jobs too. They are not in the file of a studio's data, since they belong to this computer. A new one waits while memory is short.

The pop-up over the status bar's load names each studio that runs, with the programs it started.

## Events

A page holds one stream from Core, `/api/events`, and everything a studio says comes on it: the list, a rebuild, and the events its Core part emits. A browser allows six connections to one address over all its tabs, so a stream for each studio would soon leave none for the rest of the app.

## Its process

Each studio's Core part runs in a Node process of its own (`process.ts` on Core's side, `runner.ts` inside it), so an error or an endless loop in one reaches neither Core nor another studio. They talk in JSON over a channel (`wire.ts`): Core calls the studio's routes and tools, and the studio calls Core for conversations, events and the log. Storage is files, which the studio writes itself.

- A studio that crashes shows its error and starts again after 1 s, 5 s, 30 s and 2 minutes. After the fifth crash in a row it stays off until it changes or is reloaded.
- One that answers nothing for 30 seconds is ended and counts as crashed. One that has not started after 60 seconds is ended.
- A stop runs its `onStop`, for at most 5 seconds, then ends its process and every program it started. A program that should outlive the studio must be started detached. When Core itself is killed, the studio's process notices within a second and ends the same way.
- While limits are on, it may use 512 MB and two processor threads, or what was chosen for it, with the programs it starts. At its limit it is ended and starts again ([Limits](limits.md)).
- What it prints goes to Core's log.
- Its newest 20 errors since Core started, in building, starting and running, are kept with their place in the code: `GET /api/studios/<id>/problems`.

### Resting

A process of 60 to 90 MB for each studio is much for one that nobody uses, so a studio that nothing needs has none (`rest.ts`). It counts as running all the same: its tools, jobs and widgets are listed, and whatever comes for it starts it again in about half a second: a call, a screen that shows, another studio it uses that changed, a change of its settings, or its own `ctx.every`.

- It rests ten minutes after it was last used, which Preferences, Studios & widgets changes (`studios.restMinutes`, from six minutes to a day, or never), or a minute after a start that nobody asked for. Ten and not more, because waking takes half a second and an idle process keeps its memory. It is looked at each minute, so a change counts at once. A screen that shows says so every five minutes. A change that can be undone holds it for an hour, because undoing it ends with the process. While memory is short it rests sooner ([Limits](limits.md#what-waits-and-what-never-does)).
- It stays while it has something under way: a job, a call, an answer it waits for, a program it started, a connection, a watched file, or a timer of its own that is not `unref()`ed. So a studio that knows nothing of this behaves as before, and only costs its memory.
- The studio's list entry says `resting`, which the app shows as asleep. Its switch, on the Studios page and in Preferences, is another thing: off stops it after its code has tidied up, stops its jobs, and takes its tools, widgets and schedules away until it is on again. Nothing starts one that is off. One that asks for something new is only switched on in Preferences, beside what it asks for.
- `ctx.every(name, ms, work)` is how it does something now and then: Core keeps the time and starts it when the time comes. The first time is a minute after the studio starts, also after a restart of Core, so the work itself looks whether anything is due.

## Reloading

Core watches the folder. On a change it loads the new code first. If that fails, the running version stays and the error shows in the studio's status. If it works, the old version is stopped, with everything it registered, and the new one starts; if that fails, the old one starts again. State kept in a module's variables is lost, so a studio keeps its state in storage. Screens are built by Core with React and `@workstation/ui` taken from the app, and a failed build keeps the last good one.

### The look is the studio's own

A studio brings its own look and structure: colours, fonts, layout and components. Workstation once had a package of large parts for screens, such as a board and a calendar. It is gone, because it made studios look alike and no studio used it. `@workstation/ui` and the app's theme are there for a studio that wants to look like the app, and none has to.

A screen that reads a file itself, such as a 3D model, asks for its bytes with `ctx.file(path)`. The frame's policy lets a page fetch only `blob:` and `data:` addresses, which hold what the page already has, so this opens no way out.

## Save points

Each time a studio loads without an error, its code is kept as it is (`saves.ts`), so before an agent changes a studio that works there is a way back. Points less than 10 minutes apart become one, the newest 50 stay, and they are in the machine folder (`studio-saves/`), apart from any repository the folder has or is in: the owner's own history is never touched. Files git would ignore and files over 10 MB have none.

Preferences, Studios & widgets, "Earlier versions" goes back to one, and an agent does with the `studios` tool's `back`. The code as it was just before is a point too, so going back can be taken back. The data stays as it is: a database that a newer version has changed keeps those changes. When the earlier code asks for something else, it waits for a yes as always. A backup holds the code itself and not these.

A studio may draw its own tools' calls in the chat with `ctx.cards.tool(name, Component)`. If the card fails, the usual row is shown.

## Sharing

Share, in Preferences, Studios & widgets, shows a studio's code as others would get it before any of it leaves (`share.ts`): the files, without what its `.gitignore` names and without packages, and what to look at first. That is a saved secret or what looks like a key, a person's folder, an email address, a database, and whether the code still builds from these files alone, which finds a package that would be missing. It names places and never values. The check looks for shapes, so a clean one is no promise.

Save file packs exactly the files that were shown. Workstation publishes nothing itself: the person puts the files in a repository, or an agent does with the shell after their yes, starting with the `check` of the `studios` tool. The repository is a new one or gets a new commit of these files, since the older versions of a studio's own repository are not checked.

## From a link

An add-on someone shares is installed from its link: a git repository, or a folder in one (`link.ts`, `add-ons.ts`), in Preferences, Studios & widgets or with the `studios` tool. It is fetched into a temporary folder and its files are read out of git's own store, so nothing is checked out and none of it runs. The person sees what it brings and asks for, and their yes puts those very files in the studio folder, whatever is behind the link by then. An update is only looked for when asked. It shows what it newly asks for and every changed line, and takes the place of the old folder, which moves to `.replaced/`. Removing one deletes its settings and keys, puts its code and data aside in the same way, and takes back where its tools were switched on. Its project and conversations stay.

- Only `https` works, without a name or password in the link, and git follows no redirect and reads nobody's git settings. An agent's look is held to the sites of its project.
- A private repository is read with the person's own git sign-in, and only after they say so in Preferences, for that repository and its updates (`git-sign-in.ts`). It is asked of git when needed and never kept, goes to the repository's own site only, and an agent's look at a new link never uses it.
- A repository with several add-ons, each in a folder, lets the person choose. So one repository can be a catalog. The person can keep a list of repositories, which is `repositories` in `settings/studios.json`. Workstation brings no list of its own.
- A symbolic link, another repository inside it, or a name that leads out of its folder refuses the whole. So do more than 3,000 files or 50 MB.
- What a package would run when it is installed is never run, and its packages are not fetched: an add-on brings what it needs. The look says when it does not.
- One that has the ID of a studio that is there is refused. Data, settings and keys left by an earlier one of its ID do not go to it.

What this leaves open: a yes is to code the person may not have read. It is held to what it asks for like every studio, and no further.

## Not built

Add-ons that bring picture models.
