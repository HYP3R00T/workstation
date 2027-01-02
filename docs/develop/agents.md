---
title: How agents are made
description: The prompt, commands, schedules, the web, agent files, tools from files, MCP servers, workers and questions.
order: 5
---

How to use it: [Agents of your own](../build/agents.md), [Tools](../build/tools.md) and [Schedules](../use/schedules.md). This page is about how it is made.

What every agent in Workstation is made of. Athena, a project's coordinator, a worker and the owner's own agents are built from the same parts.

## The five parts

- **Instructions.** Text in layers, general before specific.
- **Skill.** A folder with a `SKILL.md`. The prompt has one line per skill, and the agent reads the file when a task needs it. Claude Code runs it as a skill of its own.
- **Tool.** Something the agent can call. Tools come in groups.
- **Agent file.** A Markdown file that says who the agent is and which tools it starts with. Those of Workstation's own agents are called profiles in the code.
- **Conversation.** Where an agent runs. A conversation can start children, which report back to it.

## How an agent reaches the world

Use the first of these that works, so that new tools stay rare:

1. A command line program through `bash`. The owner's stored secrets are in the shell's environment by name.
2. A skill with a script, for a service that has an API and no program.
3. A tool written in Core, only when it needs Core's own state: asking the owner, starting an agent, schedules, the admin tools.

Nothing asks before a tool runs. A tool that is on is allowed, and the agent asks with `ask_human` where a decision is the owner's. What is off is switched on with `switch_ability`, and a password is given with `ask_secret`; both wait for the owner's click. Agents cannot answer for the owner or reach Core's own keys; see [Safety](safety.md). Otherwise they are not sandboxed.

An answer may ask for several tools at once. They run side by side, but for those that would get in each other's way (`conversation/runs/in-order.ts`), on both programs:

- **One that changes something** waits for those before it that change something or read a file. These are `bash`, `write`, `edit`, `run_there` and the owner's own scripts, which their group names in `inOrder`.
- **A file is read** only after the steps before it that write that same file with `write` or `edit`. A command before it is not waited for, so what a command writes is to be read in the next answer.
- **Everything else**, such as agents started in the foreground, waits for nothing.

Calls that a script of code mode makes are its own affair, and a tool of an MCP server is not in `inOrder`. Claude Code may hold back more by itself.

## The prompt

Durable puts these sections first: the folder's `AGENTS.md` and `CLAUDE.md`, the skills list, the agents list, and a note on tools that are off. Then come the instructions, built by `instructionLayers` in `apps/core/src/conversation/instructions/instruction-layers.ts`:

1. **Base.** Workstation's own text, the same for every conversation that one program answers in (`baseFor` in `instruction-text.ts`): what Workstation offers in one line per ability, how to work, and how to read a message. A program that its maker already tells how to work well (`ownHabits`) is not told the general habits again, and one that finds its tools itself (`finds`) hears of its own search and nothing of `abilities` and `codemode`. The longer text on each ability is the built-in skill `workstation`, read when needed.
2. **Owner.** What to call them, and nothing else: how an agent talks and works is in its own instructions. What an older version kept there, traits and facts, is moved to Athena's `role.md` (`old-texts.ts`).
3. **Profile.** Who the agent is, then the role it plays when it was started with one.
4. **Place.** The project, its folders, where files go; then the project's, the section's and the conversation's own instructions.
5. **State.** What changes while it runs: status, notes, a coordinator's briefing, plans near their limit.

State is not part of the instructions' own text. Each of its parts is a section (`state-parts.ts`), after all that is fixed. It is read once for each message and sent again only when its words changed, at the end of what the model has already, with the instructions left as they were. A part that is gone is taken back. So that nothing changes by itself, the briefing gives times by the clock and never ages. Notes are one part: a change to one sends them all again.

A coordinator's page and a project's settings show the whole prompt live, each part with its source and size, from the same code a turn uses. Each part is a box that opens and closes (`PromptBox`), its text rendered or raw. Athena's page has no fields for her instructions: they are files in her folder, edited there or by asking her.

## Instructions of folders further down

The `AGENTS.md` (or `CLAUDE.md`) files of an agent's folder and of those above it are in the prompt. When it reads or changes a file further down with `read`, `write` or `edit`, the files of the folders between go along with the result, the nearest last (`conversation/instructions/folder-rules.ts`). For another folder of its project that folder's own file goes along too. Each goes once, and again when it changed or when a summary took it away. What was given is read from the conversation's record, so a restart changes nothing. Folders such as `node_modules`, and places outside the project, bring none, and a file is cut at the same length as the one on top.

This is one step after a tool, the same on every program. A program that sums up by itself says how much of the record it has only in short (`shortUntil` in `models/programs/program.ts`). A helper that Claude Code runs itself is counted for itself, in memory. A command brings none, as nobody can tell which files it touches, and neither does a call from a script of code mode.

## After a summary

What a summary loses is put back from Core's records (`conversation/runs/after-summary.ts`), as `after_summary`. On a program that leaves summaries to Workstation it is one part of the prompt:

- **Skills in use**, the latest first: those named with `$name` or `/skill:name`, and those whose `SKILL.md` the agent read. One that is still among the messages kept is left out. Each gets at most 5,000 tokens and all together 25,000, or an eighth of the model's window where that is less, with half of it for one. A longer one is cut at its end, with the path of the rest.
- **Files** it changed or read lately, at most 15, with the advice to read them again. What a command changed counts too, where undo is on.
- **What still runs**: background commands and agents, with their ids.

It is made once for each summary and stands unchanged until the next, which puts a new one in its place. A long talk taken over from a program that sums up by itself begins with an account, which counts as a summary here. It looks back over the newest 2,000 entries.

A program that sums up by itself is given the same in its own session, without what it brings back itself:

- **After a summary asked for with `/compact`**, and wherever else a new session begins with a short account, all of it stands beside that account. A command that went on behind the turn ends with the old session, and the new one is told so.
- **After Claude Code's own summary** it stands in the first request that follows (`session/told-again.ts`). Claude Code brings back the skills it ran itself in that session, its own commands and the names of five files. So skills it ran itself since the session began are left out, and the list of files is given whole, as it is longer and says which were changed.

## Commands

`bash` is Durable's own, stopped after ten minutes unless the call gives another `timeout`. It runs in a process group of its own, and what a command left running ends with it.

With `background` the command becomes a task of the conversation, so it is in Activity with Stop, and the call returns at once. `commands` lists, reads and stops them. When one ends by itself or by its time limit the agent gets a message with the last lines, unless it was waiting for it. Stopping one tells nobody.

The process belongs to Core (`agent/tools/command/process.ts`): the task only sleeps until it ends. Each group has a small watcher that holds a pipe from Core, so the group ends with Core even when Core is killed. A restart does not start a command again. A helper's commands end with its answer, and a conversation's when it is archived or deleted.

Output is kept in `~/.workstation/core/commands` for a week, the newest 5 to 10 MB of each. Secrets are masked in what the agent reads, not in those files.

## Waiting

`wait` sleeps until a background command ends, a file or folder changes, or a time comes, and no model runs meanwhile. The first one ends it, and so does any message to the conversation. The result then says whether the message comes next or, as with most, once the turn ends. The call is parked in Durable, so it goes on over a restart: when Core starts, each waiting call wakes once, compares what it waits for with what it saw, and sleeps again if nothing happened. A turn that only waits does not hold up a graceful restart.

A folder counts with everything in it, but hidden files, `node_modules` and `__pycache__`.

## Schedules

A schedule sends its prompt at a time, on a repeat, or on an event, into a conversation or a new one each time (`agent/builtins/schedule`). The Schedules page and the `schedule` tool use the same store.

An event is a new file in a folder, or a new issue, pull request, comment by someone else or failed check in a project's GitHub repository, or new mail. Core looks for it: in a folder every 30 seconds, on GitHub and in the mail every five minutes, on GitHub through the owner's `gh`. A schedule remembers what it has seen, and what was there when it was made is not news. The prompt gets a list of what is new, all of it in one run. A file that is still being written waits for the next look. Nothing listens for calls from outside.

Mail comes through the owner's own connection to Gmail (`mail.ts`), with only its right to read. Core reads who wrote, about what and when, and not the text; an agent that needs more reads it with its tools. Which mail counts is a search as in Gmail, and the owner's own never does. There is no such schedule until the owner makes one, and one that an agent makes stays off until the owner switches it on: anybody who writes to them would start work that costs money.

A run is left out while the schedule's last one works, or what it handed out does (`runs.ts`): a run keeps its conversation and when its answer ended. For an event the look then counts as not made, so what it found comes again. Run now runs all the same.

A quiet schedule tells the owner only what it found (`quiet.ts`). Its prompt ends with a line that asks for only "Nothing new." when there is nothing, the same as in a run of an agent that works for Athena (`base/shared/nothing-new.ts`). Words were chosen over a tool, since they work the same on pi and on Claude Code and with every tool switched off. Nothing goes to the Inbox at the start. When the answer ends, those two words alone (`foundNothing`, one check for all of Core) make the run "nothing new", and the answer is marked `nothing`, which keeps the page from telling of it. Anything else, also an answer that is unclear, goes to the Inbox. An answer that waits for work it handed out does not count yet. A quiet schedule that cannot start is told of the first time, not the second. What an agent that works for Athena finds goes to her, so it is not in the Inbox, no alert and not unread, quiet or not (`onTeam`, in the protocol's `conversations.ts`).

An event schedule can start itself, such as when its work writes into the folder it watches. One that ran ten times within half an hour is switched off, and the owner is told. The owner's own comments never count, because an agent comments as the owner.

A schedule fails when it cannot start, cannot look, or its run ends with an error. The second failure in a row puts one item in the Inbox, and no more until it has worked again. Being offline is not a failure.

## Traces

A run's trace is every model request and tool call of it, with its time, tokens and result size. It is read from the conversation's stored entries (`models/engine/trace.ts`), so nothing extra is recorded and old runs can be read too. The chart button under an answer and beside an Activity row opens it.

The `trace` tool gives an agent the same, with recent activity, errors, the record of what ran ([Safety](safety.md)), and what failed, was refused or was asked of the owner ([Answers and history](answers-and-history.md)). An agent sees its project's conversations, one outside every project sees itself and the workers it started, and Athena sees all.

## Errors

A provider's error is put in plain words with a next step by `failures.ts` in the protocol package, for the chat, the lists and Activity alike: the sign-in, a limit, no credit, an overloaded or faulty provider, a conversation that is too long, a model that is not offered, or the network. An error it does not know keeps the provider's own words, and the raw text is always behind the row. When a subscription's limit is reached, Core adds the time it resets if the provider gave one.

## Habits

Core notices three things for the agents. Each has a switch in Preferences, Conversations.

- An answer promises something for later, and nothing in the run set it up: the agent offers to schedule it. Not while something it started still runs, because the end of that wakes it.
- The person corrects the same thing a second time, in the same project or outside every project: the agent offers a hook, a skill or a note for it.
- The same tool call fails three times in a run: its result carries the earlier tries and tells the agent to find another way.

The words are checked in code first (`conversation/learning/habit-checks.ts`). Only what that picks out is put to the decision model, or the background model in its place, and a no ends it. With no model to ask, words that plainly match are enough. So an ordinary turn costs no extra call, an offer costs one small call and one short answer, and the third habit never asks a model. None applies to helpers' answers, and none waits longer than ten seconds.

## The web

`web_search`, `web_fetch` and `browser` are on by default and switched like any tool. What they bring back stands in an `<outside>` envelope that names its source and says it gives no orders.

- **Search** asks its sources in turn (`agent/builtins/web/search.ts`): a provider whose key is saved as a secret, then DuckDuckGo, then Marginalia and Wikipedia, whose interfaces are open to programs. A source that blocks or fails is named in the answer, so a blocked search never reads as "nothing found". Core does not pretend to be a person to get around a block.
- **Reading** gives a page's text. A page that is empty without its scripts is opened in the headless browser first. PDF and Office files come as text, read in a thread with limits of its own (`computer/files/documents`), so a hostile file cannot take Core down. The `read` tool uses the same reader.
- **The browser** (`agent/builtins/browser`, `computer/machine/chromium.ts`) has an empty profile, never the owner's. Each conversation has one page (`computer/machine/pages.ts`), which stays open between turns and closes after ten quiet minutes. It may use 1.5 GB where systemd can enforce that and downloads nothing. At most two are open at once: a third closes the one longest unused. The agent reads the page as short lines with a ref for each thing it can use, and after its steps only what changed (`packages/protocol/src/in-page/in-page.js`, `computer/machine/page-view.ts`). It is also told of console errors, failed requests, and what a program can see is broken: controls that overlap, a page wider than its window, words cut off, pictures that did not load. `in-page.js` runs in a script world of its own, so the page cannot tamper with it. `studio_screen` reads studios' screens in the same way.
- **Pointing at things.** The Browser beside the chat shows that page live, as pictures Chromium sends whenever it changes, and the person can use it too, also while the agent works. With pointing on, the thing under the pointer is outlined and named; a press picks it, more presses pick more, and a drag marks an area. What they picked shows over the message box and goes with the next message: its path, words, size and styles, a picture with its surroundings, and its component and source file where the dev server tells (React, Vue, Svelte). The agent later asks for a picture of the same part and gets two, before and after, which the chat shows side by side (`computer/machine/page-pick.ts`). Studio screens and widgets are picked in the same way inside their frames (`in-page-pick.js`), without a picture, and there pointing ends after one pick. The page's words stay marked as outside content. A page the person watches is not closed for being quiet, and a sign-in they do there stays for the agent until the page closes.

## Conversations in other programs

`other_conversations` reads what the owner said to other programs (`computer/other-programs`). Each has a small reader for the form it writes, and passes over what it does not know:

| Program | Read from | Left out |
| --- | --- | --- |
| Codex: command, app and editors | `~/.codex/sessions`, `archived_sessions`, packed ones too | helpers, reviews, `codex exec` |
| Claude Code: command and the Claude app | `~/.claude/projects` | helpers, and every session a program started, which is how Workstation runs it |
| pi | `~/.pi/agent/sessions` | |
| Antigravity | the table it searches in | what is not in that table; a message has only the time of the whole conversation, so when one goes on, all of it is new again |
| Claude and ChatGPT chats | copies of the owner's data, unpacked into `conversations/imports` | |

The other programs' own variables for these folders count (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `PI_CODING_AGENT_DIR`). Only files of the known names are opened, and no links are followed, so sign-in files beside them stay closed. Nothing is copied or indexed: a search reads the files, newest first, for at most 20 seconds, and says how far back it came. Core keeps in memory only where things are: how a conversation began, where a chat is in an export, and when the owner last spoke in a conversation it read to the end. 600 MB in four programs take one to two seconds, and other work goes on meanwhile, as files are read a part at a time.

`GET /api/used-folders` offers the folders of these conversations as projects, in setup and under New project (`folders.ts`). It goes by where they were held in the last 30 days, a worktree counting as its repository, and never by what was said. A folder that is no repository needs three conversations. Left out is what cannot be a project, is temporary or hidden, or belongs to a project already.

`new` gives what is at least five seconds old, so that a line that another program is still writing is not passed over for a later one. A piece is measured as it is shown, and is never cut off, since what is missing from it would not come again.

- **`list`**, **`search`** and **`read`** give places such as `codex:<id>:<line>`, with the time, the folder and who wrote it. A search looks in the owner's words alone unless `answers` is set.
- **`new`** gives a named reader what the owner wrote since it last read, over all programs, oldest first and about 16,000 characters at a time. Its mark moves with **`done`** and the piece's number, so a run that was cut off gets the same again (`marks.ts`, kept in `~/.workstation/core/other-programs.json`). The first time it starts at `since`, 30 days back if not said.

A program is open to agents once its name is in the setting `agents.otherConversations`, which no agent can change. While none is, or for one that is asked for by name, the tool asks on a card. What it gives is marked as text from outside, and what looks like a key is hidden.

## Undo

Core looks at the folder before and after each tool that can change files (`write`, `edit`, `bash`, `generate_image`; a tool group names its own in `changes`), so what a call changed is known whatever a command did. The card under an answer opens the list: each file's lines, undo for one or all, and do it again. The code is `computer/files/snapshots.ts`, `conversation/changes/change-records.ts` and `conversation/changes/changes.ts`.

- A folder's copies are in a git store of Workstation's own, `~/.workstation/restore/`, for two weeks. The project's repository, index and branches are never written, and a folder without git works too.
- A file is put back only while it is exactly as the agent left it. One that someone changed since, or between two calls, stays, and the list says so. Something the person saves while a command is running cannot be told from the command's work, so nothing is undone before the list was shown, and an undo can itself be undone.
- A helper's changes are part of the turn that started it. When two conversations' commands ran at the same time and saw the same change, neither undoes it along with the rest.
- Left out: files the project ignores, files over 10 MB, other repositories inside the folder, folders with more than 50,000 files or the whole home folder, and what a background command writes after its call returned. The list names what it knows was left out.

## Stop everything

Stop everything, in Activity's header and the palette, ends every answer, worker, background command, wait and open question at once (`conversation/runs/stop-all.ts`), and goes on until nothing has run for a moment. Work handed to a project is set aside first, so nobody is woken to hear that it stopped. Schedules stay, and so does a merge under way, because half a merge is worse than a whole one.

## Agent files

An agent is one thing: a role (the text), its abilities (tools, skills, model) and, if it starts by itself, a schedule. The schedule is not in the file, where whoever writes the file could start work: it is one of the [schedules](#schedules), given with the owner's yes, and the agent works for Athena with it ([Who does what](athena-and-projects.md#who-does-what)).

A Markdown file with frontmatter, in the format Claude Code reads. The body is the agent's instructions.

| Field                     | Meaning                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| `name`, `description`     | Required. The description is what a model reads to choose the agent                              |
| `tools`                   | The only tools it keeps. Missing means the conversation's                                        |
| `on`, `off`               | Tools that start on or off for it. A switch set on the conversation still wins                   |
| `disallowedTools`         | Tools it does not get. In Athena's, the coordinator's and the worker's profile it reads as `off` |
| `model`                   | The model it runs on. Missing or `inherit` means the conversation's                              |
| `skills`                  | Skills loaded when it starts                                                                     |
| `agents`                  | Which agents its prompt lists: `none`, `all` or names                                            |
| `workers`                 | The profile its children get, for Athena's and the coordinator's files. Not in the form          |
| `mode`                    | `be` or `ask`, below                                                                             |
| `effort`                  | How hard its model thinks: `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`           |
| `maxTurns`                | A limit when it runs as a child                                                                  |
| `tone`, `avatar`, `color` | How it speaks and looks                                                                          |

Claude's tool names are read as Workstation's: `Read`, `Write`, `Edit` and `Bash` as they are, `Grep` and `Glob` as `read`, so an agent that only reads is not handed the shell.

A file means the same on pi and on Claude Code ([Claude Code](claude-code.md)): an agent started as a helper has only the tools, the skills and the model its file names, with the skills in its own folder, and starts with nothing but its task. What its file says about the services Claude Code is connected to is checked at each of its calls (`session/guard.ts`), as for a conversation that is an agent. A helper never has a tool that the agent which started it lacks, and a Lead's worker keeps to its file in later turns too (`file` of the stored conversation). The tools and MCP servers in its own folder it does not get, on either program: that would need the same tools in `configureChild` and in the later turns of a worker. What its file names and it does not have here, a tool or a model, is in its instructions, so that its report says so. None comes with Workstation except the profiles of its own roles. The owner's are files of their own: one put into `agents/` counts within seconds, a set of them is a folder added on the Agents page, such as a repository they cloned, and `make` writes one an agent was asked for.

Files are looked for in the places below, then in `.claude/agents` and the agents of the plugins that are on in Claude Code ([Abilities](abilities.md#plugins)), then among Workstation's own profiles. Workstation writes a new one to `agents/` in the owner's folder, and changes one in `~/.agents/agents` where it is. An owner's file named `athena`, `coordinator` or `worker` replaces that profile; a project's or a plugin's file cannot.

## Places

Skills, agents, hooks, tools and MCP servers (`mcp`) are looked for in the same places, nearest first (`base/shared/places.ts`):

1. `.agents/<kind>` in the project's folder and its parents up to the repository's root. In a studio's folder its own `<kind>` folder counts as well, whether or not the studio is on: a studio that is on and names the folder in `studio.json` brings it to every project.
2. `<kind>` in the owner's folder, for every project.
3. `~/.agents/<kind>`, for all but hooks, which other agent programs read too.

An agent kept as `agents/<name>/<name>.md` in the owner's folder can have `skills/`, `mcp/` and `tools/` beside it. They come before all of the above in a conversation that has become this agent, and no other conversation gets or sees them. A helper of its name that works on the side gets the skills only, and an agent of a project with the same name gets none of it. Its servers and tools wait for the owner's yes as any do.

Of two with one name the nearest is used. The interface marks it as replacing the other, and the other as replaced. What came with a project's folder is only text until something runs it: a hook also needs the owner's yes to its exact file, and until then the owner's own hook of that name keeps running, so a cloned repository can't stop one by its name.

## Tools from files

A file in `tools/` is a tool: a few fields, its inputs and a script in bash, node or python, or steps (`agent/tools/made/file.ts` has the format). It is offered as Workstation's own tools are, with the same switches, and needs no restart: the files are read before each answer (`agent/tools/made/service.ts`).

- **It runs after the owner's yes** to the file exactly as it is, given on a card or in Preferences, Tools. A change in the file, or in a file its script names, waits for a new yes. The yeses are in the machine folder, so another computer asks again. What a script loads in ways its text does not show is not covered.
- **It can do what an agent's shell can**: it runs inside the same fence, in the conversation's folder, with the project's secrets by name. Its results are masked and cut as any tool's.
- **A project's own tools are only in that project.** One with the name of the owner's takes its place there, once agreed to. A name of Workstation's own cannot be taken.

The `make` tool writes, tests, moves and deletes skills, agents and tools (`conversation/abilities/making.ts`). A skill or an agent is words and counts at once. The built-in skill `workstation` tells an agent which kind fits a wish.

### Tools of several steps

With `run: steps` the file has steps in place of a script, each done by an agent, a command or another tool, one after the other (`agent/tools/made/steps.ts`). This is how Workstation does workflows. It is a kind of tool, not a thing beside tools, so the yes, the levels, the switches, search and `make` need nothing new.

- **A step is a call of the conversation's own tools**, made by the run and owned by it (`agent/tools/made/flow.ts`): `agent`, `bash`, `ask_human` or the tool it names. So a run can do nothing its conversation could not, and hooks, the fence, limits, the record and Stop hold for each step.
- **Data is handed on as data.** A place such as `{{draft}}` is filled in after a tool's input was read as JSON, and a command has values in its environment, so no text becomes code.
- **A check sends work back** to an earlier step with what it found, at most as often as the file says. An agent that checks ends with a verdict; without one the work goes back.
- **Nothing keeps a run but Durable.** It sleeps while a step works. When it wakes, also after a restart, it goes through the steps again from the first, and those that ended give their stored result. The file is kept as it was at the start. A command that a restart cut off may have done its work, so the owner is asked before it runs again, unless its step says `repeat: yes`. Taking back the yes ends a run at its next step.
- **It holds its conversation's turn**, as an agent in the foreground does. Steps do not run side by side, and one such tool cannot call another.

The chat shows a run as one card with its steps, and the agent behind each is one press away.

## MCP servers

This is how they are on both programs. Claude Code has servers of its own besides: [Connections](claude-code.md#connections). Preferences and the panel Can use call both connections.

A file `mcp/<name>.json` is one entry of the `mcpServers` shape other programs share: a program on this computer, or an address. It can be for everything, for a project or in a studio, and agents find, research and add one on the owner's yes.

- **The yes is for the file and for the tools** the server offered then (`agent/tools/server/service.ts`). When either changes, all its tools wait for a new yes, and the card says which are new, changed or gone. A package without a version can still change inside: the card points that out.
- **Its tools are like any others**, `mcp__<server>__<tool>`, a group with the usual switches, and always found with `abilities`. The prompt only says how many there are.
- **What it says is a stranger's text.** Each description and answer is introduced as the server's words. An answer is cut at 20 KB and masked. A script gets a tool's data too when the server says its shape, and that shape is part of the yes (`agent/tools/server/data.ts`).
- **It gets little.** A program runs inside the fence, as a studio does, with a short environment and only the secrets its file names as `${NAME}`. It starts at the first call and ends after some minutes without one. Its sign-in is in the machine folder, which agents cannot read, and goes when the yes is taken back.
- **What it can still do:** a program can read what an agent's shell can read and use the network, and a server on the network keeps what agents send it.

**Ready services** (`agent/tools/server/services.ts`): Gmail, Google Calendar and Drive, GitHub, Slack, Notion, Linear, and Jira with Confluence, each with its maker's own server. Connecting one writes its file with the rights for only reading, unless the owner allows changes, and their click is the yes. The rights are fixed in the code because a server offers every one it has when asked. Google and Slack take only apps they know, so the owner registers one of their own there; its secret is kept with their secrets. Connected for one project, a service has its file in the project's folder and a sign-in of its own, so each project can be in another account. A server that is set up with an app is signed in to before it is used, since Google's lets anyone connect and refuses only the calls.

The search in `make` names a ready service first, then searches the official registry; how to look into one is in `mcp.md` of the skill `workstation`.

## Be and ask

- `#name` at the start of a message turns the conversation into that agent. The history stays. `#` alone turns it back. One agent at a time.
- An agent with `mode: ask` runs as a child instead and reports back.
- A model starts a child with the `agent` tool.
- `$name` loads a skill; on Claude Code it calls it ([Abilities](abilities.md#skills)). Several can be named at once.

A new conversation starts as the agent its project names, or else the machine's, or none.

## Switches

Tools, skills, agents and hooks are switched at three levels: the machine, a project, a conversation. The most specific level that says something wins, and clearing it goes back to the level below. All three are read by `apps/core/src/base/shared/switches.ts`.

A profile's own defaults come between the project and the conversation: a project's Lead has reading, commands and helpers on, and file editing off. What is switched off for a project is off for its Lead too; editing switched on for a project stays off for the Lead, which hands that work out. Only the Lead's own switch goes over both.

**One tool for what belongs together.** A tool has several actions where they are about one thing: `admin_organize` for projects, sections and conversations, `admin_settings`, `admin_self` for a coordinator's own notes and files, `admin_work` for the ledger and the questions, `admin_dev` for Workstation's own development, `make` for everything that is a file, and `trace` also for what was spent. What a call needs is still decided by its action: the Admin mode, a card, or being Athena. The cost is that actions of one tool share one switch.

The old names still count where someone wrote them down (`base/shared/renamed-tools.ts`): a switch that was off keeps the whole tool it went into off until someone switches that one, a switch that was on gives nothing more, a hook for an old tool still runs on its calls alone, and an agent whose own instructions name one is told what it is called now.

**What a list shows.** A conversation's tools, on its setup, leave out what no switch makes work there: tools only for workers or only for Athena, those that wait for something to be set up in Preferences, and on Claude Code those whose work it does itself. The test tool `stub_report` is there only with the scripted model.

## Cards and the search

A tool, a skill and a studio can each have a card: when to use it, when something else is better, and what it goes well with. A tool's is beside its entry in its group, a skill's is `when-to-use`, `when-not-to-use` and `goes-with` in its frontmatter, and a studio's is `card` in `studio.json`. Cards are not part of the prompt. People see them where they switch the thing.

**One search.** The `abilities` tool searches everything there is by the job: tools, MCP servers' tools, skills, agent profiles, widgets and studios, on or off. The prompt holds only short lists: the nearest skills and agents with a line each, more by name, and the rest as a number (`base/shared/short-list.ts`).

**What a tool says of itself.** A tool that is sent with the first request says what it does, what comes back and its limits, and ends with its card: when to use it, and when something else is better. The card is one text (`agent/tools/card.ts`): the owner sees it in Preferences, and `abilities` prints it. So a tool that gets better words gets them in all three, which a test checks. `ask_human` has three fields, `effect`, `revision` and `agent`, that only one who leads others needs: Athena and a project's Lead get them, and all others get the tool without (`plain` in the tool's group).

**Rarely used tools** are marked `deferred`, Durable's word for them; tools from files and from MCP servers always are. Their names stand on one line of the prompt, and `abilities` loads what it finds for the next step. Where `abilities` is off, they are all sent in full. A test shows that the search finds each built-in one among all there is; how well real models look is still to be seen in use.

What a conversation is sent before its first message, in tokens, counted as four characters each. Before is without the short lists and the search, after is with them:

| | 5 skills and 5 tools, before | after | 100 skills and 100 tools, before | after |
| --- | --- | --- | --- | --- |
| Ordinary conversation | 9,961 | 5,433 | 17,238 | 6,434 |
| Project's Lead | 15,431 | 7,946 | 22,708 | 8,908 |
| Athena | 15,623 | 8,185 | 22,900 | 9,148 |

## The `agent` tool

One tool hands work to another agent and tends the ones left running (`apps/core/src/agent/tools/agent`).

- `start` with a `task`: a child does it and its answer comes back. `agent` names the role it plays. With `background`, the caller goes on and the answer arrives as a message.
- `message`, `wait`, `stop` and `list` are for background agents.

A child runs on its parent's model and thinking level, unless `model`, `effort` or its agent file says otherwise. The level is brought to the nearest one the model has.

Workers of one agent can tell each other what the other needs to know with `message_worker`, which only workers have. The message joins the other's running work and shows in both conversations, marked as a colleague's. A worker that has finished or not started cannot be told anything, so nobody is woken with no one left to read the answer.

Only so many children answer at once: 3 unless Preferences says otherwise, which leaves room on a machine with 15 GB when each runs tests or a build. The rest wait in the order they came, shown as Waiting its turn, and Stop ends one that waits. While limits are on, one also waits when memory is short ([Limits](limits.md)). A message to a child that already runs never waits. The owner can also limit the time and the tokens of one task, both off by default. A child stopped at a limit keeps its conversation, and its report says which limit it was (`conversation/workers/worker-runs.ts`).

A child sees none of its parent's conversation, has the tools its parent's switches leave on for a worker, and cannot ask the owner or start agents of its own. Core checks a background worker's report against what the worker did before its parent sees it: a claim that something was committed, pushed or tested needs a matching command in its history. A report that fails goes back once with the reasons.

## Starting afresh

On pi, `start_afresh` clears an agent's context in the middle of its work and goes on from a note it writes. It is pi Durable's handoff, so the run does not end and the older messages stay in the transcript. Core marks the note as the agent's own words and puts its quote of the owner's request beside it, and forwarding that request to a worker still works after it.

## Forms and cards

`ask_human` also takes a form: several fields, each text, a number, a date, a choice or yes or no. Core checks every field, and the answer comes back as JSON by field id.

`show_card` shows something in the chat and does not wait: a table that sorts, a bar or line chart, a list to tick, buttons, or a page of the agent's own. The card is drawn from the call itself, so nothing else is stored. A choice on a card is sent as the owner's message with the ids they chose, once.

A page runs in a frame whose policy gives it an origin of its own, no network and no way to the app or its session (`http/apart.ts`, which the file viewer uses too). It cannot send anything back; for an answer there are the other cards.

## Questions to the owner

`ask_human` asks and waits without holding anything, so a question survives a restart. The owner may answer, decline, or discuss first.

A question is one record that every view shares: the conversation that asked, Athena's, and the Inbox. It is `pending`, `saved` (answer later) or `resolved`. A second answer is refused. A message typed while a question waits sets it aside in a conversation of the owner's own; in a coordinator's or a worker's it waits its turn and settles nothing.

A coordinator that asks on behalf of a worker names it. The question is then held by Core, the coordinator goes on, and the answer goes to the worker with Core's record of the owner's words.
