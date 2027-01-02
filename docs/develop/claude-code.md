---
title: How it runs on Claude Code
description: 'The installed Claude Code in pi''s place: its sign-in, its steps, what it may reach, and what happens after a crash.'
order: 7
---

How to use it: [On Claude Code](../start/claude-code.md). This page is about how it is made.

The model of a conversation says which program it runs on: Claude Code is a provider of its own, `claude-code`, so `claude-code/<model>` is the Claude Code installed on the computer and every other model is pi's. `onClaude` in `models/claude-code/runs-on.ts` is the one place that asks. There is no setting for all: the default model for new conversations, a project's and a conversation's own decide in that order, for Athena, Leads, studios and schedules too. A thread takes the model of the Lead that starts it unless the Lead names another, of either program. A model that an agent's file names without its provider means the one on the program of the conversation the agent is used in, where that has it. A running answer ends on the program it began on; the next message goes to the other. Nothing changes the program by itself, also not at a limit.

Claude Code's models can be chosen where its program is found (`ProviderState.ofPrograms`). Models & providers has it in a section of its own, Other programs, where the state of the installed one is too. Once it has answered, the Claude account in use is at the start of the status bar.

Before, one setting held for everything (`agents.runsOn`). At the first start after the update, `conversation/workspace/own-models.ts` gives every conversation and project the model it ran on that day, so none changes its program, and makes the choice of that day the one default model. The old values stay in the file, unread.

Whatever Claude Code does itself is left to it: its tools for files, commands and the web, its summaries, its MCP servers and plugins. Workstation adds what it lacks: Athena, memory, agents of the owner's, schedules, studios, cards, the fence, and work that goes on after a crash. Its memory, agents, skills and conversations are the same on either program, so a conversation can go back and forth.

## The sign-in

Workstation starts the `claude` command as it is, the one the owner's terminal finds, with the sign-in it has. It never asks for that sign-in, reads it or keeps it, and it offers no sign-in to a Claude account of its own: in Models & providers, Anthropic takes an API key only. An older sign-in in Core's files is not used. Keep it so: Workstation runs an unmodified Claude Code that each person signed in to themselves, never offers a Claude sign-in or handles its tokens, and names no feature after Claude Code.

When the owner's `claude` picks another account, the next message goes on there with the same conversation.

## The logos

Both programs are shown with their maker's own drawing, unchanged, and only to say which program is meant (`ProviderLogo.tsx`). Pi's comes from the [press kit](https://pi.dev/press-kit), Claude Code's from [its page](https://claude.com/product/claude-code).

## Several accounts

The owner can add Claude accounts of their own besides the one their `claude` has, in Preferences › Models & providers, and choose which one answers in a menu of the status bar. It is switched only there. Each added account is a configuration folder of Claude Code's (`CLAUDE_CONFIG_DIR`, which its documentation has for this) in `~/.workstation/claude-accounts`, and `claude auth login` signs in to it in the terminal panel. Workstation makes the folder, starts that command and names the folder when it starts Claude Code. It never reads the sign-in (`accounts.ts`, `program.ts`).

- **Not `claude setup-token`.** It prints a token that lasts a year, for Workstation to keep and hand on, which it must not do. Such a token may also only ask models, so the plan's use could not be looked up on request.
- **A name for each**, such as a client's, is Workstation's own and kept in `names.json` beside the folders. It shows wherever the account does, and in the status bar once there are two or it has a name; one without a name is "Account 1", "Account 2" and so on. The email shows only in Preferences, after a press of the eye, so that a shared screen gives nothing away.
- **What is used of each plan** is in the status bar and on the Usage page. At the right of the status bar a number shows the limit of the account in use that is closest to full, and the menu of the account has the 5 hours and the 7 days of every account with when they reset. Neither is there before Claude Code has answered once. The account in use tells it whenever a model's response changed it, also in the middle of an answer and for Core's own small questions, and the page shows it at once. What is used elsewhere, as in a terminal or on claude.ai, shows with the next response here. Another one is asked only on a press of its button there or when the menu opens, unless it was within five minutes (`plan-use.ts`): Claude Code is started in that account's folder and asked `get_usage`, the same as its `/usage`. No model answers, so it costs nothing. Anthropic calls that message experimental, so look at it at an update.
- **For one conversation** the owner can choose an account of its own (`accounts` of a stored conversation, by provider; `PATCH /api/conversations/:id` with `account`). All others follow the one in use, `claudeCode.account`, which is also where Core's own small questions go. `ClaudeProgram.answering` decides at each start, so two conversations can answer on two accounts at once, and each answer and what its helpers spend count for the account that gave it. Helpers, the workers a Lead starts, a fork and a cleared coordinator take the choice along. An account that was removed, or that nobody is signed in to any more, never stops a conversation: the one in use answers, and the chosen one again once it is signed in to.
- **Switching** counts from the next message; a running answer ends on the account it began on. The conversation goes on with the same saved session, which stays in the folder it began in. An account nobody is signed in to is refused before the session is touched.
- **Workstation switches at a share of the plan**, 90% unless the owner sets 95% or switches by hand alone (`claudeCode.switchAt`, `plan-watch.ts`). When the 5 hours or the week of the account in use come to it, the other signed-in accounts are asked what is used of theirs, and the one with the most room answers from the next message on. The same happens when the limit itself is reached; Retry then goes on with the stopped answer. Where no other has room, nothing changes. An account the owner just chose by hand is not left for what was used of it before. Only the account in use moves: a conversation with an account of its own stays on it, also at the limit, and the news says so (`chosen` in `planNews`). Agents cannot switch.
- **It is said once** in the app or by the computer, as the notification settings have it, also with one account and where nothing was switched (`planNews` in the workspace, `PlanNews.tsx`).
- **What is used is kept apart** for each account. An answer that still runs after a switch counts for the account it began on.
- **Connections and plugins** are those of the owner's own `claude`, whichever account answers. A server that Claude Code signed in to itself may need that again on an added account.
- **All are alike**: each can be signed out of and removed, also the one in use, after which another one that is signed in answers. Removing the owner's own signs their terminal's `claude` out too, which the question before it says; it is back in the list once somebody signs in there. An added one's folder stays, for the conversations saved in it. Workstation Dev cannot sign the owner's own out.

The owner's settings of Claude Code are left out (`--setting-sources ""`), and so is its memory, because Workstation brings its own. Its MCP servers, its plugins and the hooks in its settings are named at the start instead, and so are Workstation's own skills. How each kind of ability works here is in [Abilities](abilities.md).

## Connections

What Claude Code reaches is its own: MCP servers, the connectors of the Claude account, and plugins. Workstation shows them, switches them, adds to them and starts their sign-ins (`connections.ts`), and keeps no copy. They are at one of two levels: the computer's or a project's. A project's Lead has none of its own.

| Level         | For                       | Where Claude Code keeps it                              |
| ------------- | ------------------------- | ------------------------------------------------------- |
| This computer | Every project             | Its `user` scope                                        |
| One project   | That project's agents     | Its `local` scope, under the project's main folder      |

- **Its own sign-in.** Claude Code keeps a sign-in by the server's name and address, not by its folder. So a server added for one project gets the project's name after its own, such as `gmail-shop`, and two projects can be in two Gmail accounts. Two projects in the same repository share what is kept for it.
- **The Claude account's connectors** have one sign-in for the whole account. A project can switch one off, but not give it another account. For a Gmail of its own a project needs a server added for it, with an app that the owner registers at Google.
- **A switch in a project** goes over the computer's, as with tools, and is saved in the same place, as `connection:<name>` and `plugin:<id>`. What is off is not offered to the model (`--disallowedTools`), or, for a plugin, not started. A plugin is always installed for the computer; added for one project, it is switched off for the others.
- **An agent's file counts for them too** (`services.ts`). In a conversation that has become an agent, `tools` leaves only the services and tools it names, and `disallowedTools` takes away. Where it names none, no server is started and the account's connectors are off. Every call is also checked before it runs, as a service that nobody knew at the start can only be refused then. An agent that works for Athena gets only what its file names, also without a `tools` line, and no tools at all while its file is missing.
- **A project's own takes the place of the computer's** for the same service there ([Abilities](abilities.md#mcp-servers)).
- **Adding** takes the install command that a service shows. Core reads it (`add-command.ts`) and accepts `claude mcp add`, `claude mcp add-json`, `claude plugin install` and `claude plugin marketplace add`, with the options it knows. The owner sees what it adds, from where and for whom, with keys hidden, and presses Add. It never goes through a shell, and a configuration goes to Claude Code on standard input, so that no key is in the list of processes.
- **Preferences › MCPs lists all there are**, also those that wait for a sign-in, with a button for it, and those of plugins under their own heading. What a plugin brings is there as soon as the plugin is.
- **Can use and a project's page show only what is connected**. What was never signed in to waits in the dialog that connects, under the level it is at. One that was ready before and lost its sign-in stays in the list until it is switched off, and so does one the owner added that does not start. Core remembers only the names that were once ready (`once-ready.ts`).
- **State and sign-in** come from control messages to a Claude Code that is started for them alone (`probe.ts`), the same that Anthropic's Agent SDK sends: `mcp_status` and `mcp_authenticate`. No model is asked, so it costs nothing. The connectors of the Claude account are not in its first answers, as it asks claude.ai for them. So a list is given at once with what is known, says that it still looks (`looking`), and the page reads it again until all have answered. A server that a conversation was started with and no list has makes the next list look anew. A switch goes by name, so it holds for a server from its first moment, whether a list had it or not. Claude Code itself waits for the browser and keeps the sign-in. Look at both messages at an update.
- **Three kinds of sign-in** (`sign-ins.ts`). For a server of its own or a plugin's, Claude Code gives a page, waits for the browser on a local port and keeps the sign-in. A connector of the Claude account is signed in to on claude.ai, which tells nobody here, so the list is asked again when the owner is back in the window. A service that lets in only registered apps, as GitHub's and Asana's do, needs a client ID or token of the owner's, added under Connect; the row says so.
- **Only the owner** may do any of this: the routes are refused to programs and agents.
- **In Workstation Dev** the lists and switches work, and so do sign-ins to the Claude account's connectors. Claude Code's own files are read-only there, so nothing can be added, and other sign-ins are refused before a page opens, unless a Claude account added in Dev is in use, whose folder is Dev's own.

## How a conversation runs

Claude Code is a provider to pi (`models/claude-code/claude-code.ts`), so Durable keeps the conversation as it does for any model, and the rest of Workstation sees no difference.

- **One process for each conversation** (`session.ts`), started at a message and ended after ten quiet minutes. A quiet process costs no tokens. The next message goes on with the session Claude Code saved.
- **Its steps are Durable's tool calls**, under Workstation's names (`names.ts`). Before a step, Claude Code asks Core through a hook and waits. Durable's own machinery decides: switches, the owner's hooks, cards. Then Claude Code takes the step, and Durable records what came of it (`extension.ts`).
- **Workstation's own tools** are an MCP server in Core (`door.ts`), open only to that process, with a word that only it has. Tools that are rarely used are named and loaded when needed, so the context figure in a conversation's setup does not count them.
- **At the end of a round of steps** Claude Code waits until Durable goes on, so a message written meanwhile, or a changed instruction, goes along.
- **A steer moves a long step to the background** (`under-way.ts`), as Ctrl+B does in a terminal, so the agent reads it within a second and the step goes on. It takes Claude Code some three seconds to name a step that can be moved, and nothing can be moved while the model thinks or writes: then the message waits for the next step. Claude Code would begin a turn of its own when such a step ends, where nobody listens. The hook `UserPromptSubmit` keeps it from that, and the end is told to the conversation as a message. The agent cannot start anything in the background by itself.
- **Its agents are Workstation's**, in every conversation: `agent` is the same tool as on pi, so a helper has the same tools, skills, servers and limits on both, and can run on either program by its model (`agents.md`). Claude Code's own Agent and SendMessage are not offered (`threads` in `session/guard.ts`, `doneThere` in `names.ts`). Several agents started in one round work side by side only because the tool says `readOnlyHint` there (`hook-answers.ts`).
- **A helper mostly has no record in the workspace.** Before it starts, `places.know` finds out whom it works for. It works in its own worktree or its parent's folder, with the secrets of its parent's project and inside the fence. It gets no service of Claude Code's that its parent or its file does not have: that is worked out as it is made and kept with its conversation (`HelperServices` in `agent/agents/use.ts`), and one with nothing kept gets none. Its process ends half a minute after its answer.
- **A plugin's skill may run in a helper of Claude Code's own** (`context: fork`), and so may one from before. It has no more than the conversation has, and none of Workstation's tools. Claude Code saves its steps in a file beside the session, and `helper-view.ts` reads that for `GET /api/conversations/:id/helpers/:helper`. The Activity panel shows it when its step is pressed. What a steer moved to the background is in `ConversationInfo.helpers`: chips above the message box, each with a stop.
- **What is cut off is told of.** When Core or Claude Code ends, what runs behind the turn ends too. `saved.ts` keeps what that was, and the conversation is woken with it when Core is back, or at once when Claude Code ended by itself. The work of a helper of Claude Code's own is then started anew with `agent`. Workstation's helpers are not behind the turn: they go on after a restart, as on pi.
- **A session with something behind it is not started again** for a changed note, agent or tool, only for another account, folder or model, and then it is told what was cut off.
- **A tool that is switched on** during a turn is there for the next step. One that Claude Code was not started with, it cannot get while it runs: Core ends it after the round and goes on with the saved session.
- **Instructions** are the ones pi gets, plus a short note on names. A changed paragraph is told as a note, so that the cached beginning stays. Only when something fixed was taken away does a session get its instructions anew; of a part of the state that is gone, such as the notes, it is told that it no longer holds.
- **Core's small questions**, such as a title, are a process each, without tools and with nothing saved (`one-shot.ts`).

## Reach

Claude Code itself runs outside the fence, as the program the owner installed. What an agent does with it does not:

- Its commands run in the fence: Core puts the fence's own command in place of the one Claude Code was about to run.
- The files it reads and writes are checked first, and a refusal names `ask_to_change`. The check comes before the step, so a link that changes in between is not caught, as it is with Core's own file tools.
- A plugin's skill that runs in a helper takes the same way, and cannot use Workstation's own tools. The check before a step tells the two apart.
- Its settings and sign-in, `~/.claude`, `~/.claude.json` and the other accounts' folders, cannot be changed by an agent.
- Its MCP servers, plugins and hooks run as they do in Claude Code: outside the fence, since the owner put them there. A hook in its settings cannot rewrite a step; one of a plugin can ([Abilities](abilities.md#hooks)).
- Workstation's own skills are given to it without what would start a program outside the fence ([Abilities](abilities.md#skills)).

Secrets are in a command's environment and are taken out of what the model reads, as on pi.

## Agents by name

They are cast as on pi ([How agents are made](agents.md)), from the same files. `conversation/claude-code/claude-agents.ts` and `helpers/helpers.ts` gave them to Claude Code as helpers of its own. No conversation uses that now: `threads` in `claude-ops.ts` is the one place that decides it.

## When something ends

Workstation keeps which steps were let go and when (`saved.ts`), and Claude Code keeps what came of each in its own transcript.

- **Core ends or crashes during a step.** Claude Code finishes that one step, writes down its result, finds nobody to ask, and ends. When Core is back it waits for that process, reads the result, and goes on. The step is not run again. A step without a result is told as cut off: look before doing it again.
- **A question waits.** The card stays, and its answer is told when it comes.
- **The saved session is gone**, or cannot be continued. A new one begins with a short account: Claude Code's last summary, what was said since, and the way to search for the rest. It is never the whole conversation. About 40,000 characters are the most. Each message in it says once who said it and when, in a tag that is none of a new message, and nothing quoted in it can begin or end a part. Skills in use, files and what still runs come beside it ([After a summary](agents.md#after-a-summary)).
- **Another model answered in between**, after the model was changed. The session is told what was said meanwhile, in the same way.
- **A model of a provider goes on with a long conversation.** Claude Code kept its own session short, while Durable has the whole conversation, which that model would be sent. So from 40,000 characters on, or fewer for a model that takes less, an entry stands in place of all before it, with the same short account (`conversation/runs/change-program.ts`, `session/account.ts`). All that was said stays to read and to search. Claude Code's session counts as told of that account, so on the way back it hears only what came after. It still knows the whole talk then, while the record has only the account: a `/compact` that finds too little in the record has a new session begin from that account and what came after. No summary is written then, so the line in the chat says only that the agent goes on from a shorter account. A shorter conversation goes on whole.
- **The program is changed while an answer runs.** The answer ends where it began. What was written meanwhile is answered by the new one: the change is made as the answer ends, before the next begins.

## What is different on Claude Code

- Preferences and project settings show what there is for both, and say beside a setting, tool or section that it counts on one alone (`OnlyOn.tsx`). A setting names its program in its declaration (`runsOn` in `packages/protocol/src/settings/definition.ts`), and a tool in `onlyOn`. What is for Claude Code is left out where it is not installed. The panel Can use goes by the conversation's own program.
- The background model, the model for summaries and retries count on both ([Preferences](preferences.md)). Without a choice, the background model is taken from the program of the default model first. Retries are Core's, after Claude Code gave up on its own.
- Making pictures, sound and video still uses the providers connected for pi.
- Code mode and Workstation's own summaries are not there. Claude Code summarizes by itself, by its own limit unless the owner picks one: then Context limit, a setting apart from pi's (`claudeCode.contextLimit`), becomes its `autoCompactWindow`. The switch for automatic summaries, also a project's or a conversation's own, is its `autoCompactEnabled`. It summarizes about 33,000 tokens before the limit, and takes no notice of one below 100,000. In 2.1.358 its own is 400,000 for all four models, though each has a window of a million; `claude -p --model <id> /context` shows it (at an update, check `CLAUDE_USUAL_CONTEXT`). It has nothing for Summarize at or for summarizing ahead. A summary asked for with `/compact` is Core's: the model chosen for summaries writes it, and the recent messages are kept word for word as on pi.
- It thinks at low or more: there is no level below, and none of its models can be told not to think.
- Limits in dollars count paid keys and not the plan. The plan has a limit of its own, **Subscriptions, without you**: at that share, work without the owner waits (`#planReached` in `models/usage/spending.ts`). How much is used is what Claude Code says with its answers.

## The boundary

Workstation wraps round the program that answers, and asks what that program can do instead of which one it is. `programOf(model)` in `models/programs/programs.ts` gives the facts: what it finds tools with, whether it sums up by itself, whether its maker tells it how to work, which tools are only there with it, whether it runs skills itself, and what a conversation loses without it. `program.ts` says what each fact means. Claude Code's are in `models/claude-code/as-program.ts`, and pi's in `models/programs/pi.ts`. The page gets those it needs from Core: with the provider (`program` in `GET /api/providers`), and with a conversation (`brings` in its setup).

A further program would have to bring:

- a provider for its models, as `models/claude-code/provider.ts` is, which runs its steps through Durable's tool calls;
- its facts, in the list in `programs.ts`, and its name in `RunsOn`;
- for the hooks, `TakesSteps` where it takes steps by itself: it must wait before and after each one.

What still names Claude Code outside its folders sets it up, shows its accounts and connections, moves old settings, or opens it as Core starts.

## At an update of Claude Code

Check that the control message `background_tasks` still moves a step, that `stop_task` ends one, that an agent's `task_started` has `is_backgrounded` and `task_type`, that calls of `mcp__ws__agent` in one round run side by side, that a plugin's skill with `context: fork` still runs, that a turn kept from it by `UserPromptSubmit` still ends with a `result` of no turns, also for what it asks after as a session goes on (`unfinished_at_resume`), and that the note on that begins with `<task-notification>`. Check that a skill of Workstation's still runs (`$name`, `own-skills.ts`), that its front matter has no new field that starts a program, the names and arguments of its tools (`names.ts`), the hooks `PreToolUse`, `PostToolUse` `PostToolUseFailure`, `PreCompact`, `PostCompact`, `SessionStart` with `compact` (only as a command, before `PostCompact`, and with at most 10,000 characters from each) and `PostToolBatch` with `updatedInput` and `updatedToolOutput`, that each tool's `tool_response` still has the shape in `results.ts` (in another one a change is dropped without a word), that `PreCompact` with `decision: "block"` still holds up an automatic summary, that it still brings back the skills it ran after a summary of its own, and only those, the shape of its transcript (`transcript.ts`), the flags in `launch.ts`, and its settings `autoCompactEnabled` and `autoCompactWindow`. `--bare` ignores the plan's sign-in, so it must not be used, also when it becomes usual for `-p`.
