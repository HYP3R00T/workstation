---
title: Answers and history
description: What is written down of each answer, of what went wrong, and of the instructions and settings as they were.
order: 11
---

How to use it: [Checking the work](../use/changes.md). This page is about how it is made.

What Core writes down so that somebody can later say whether the agents got better or worse, and what a change to their instructions did: one row for each answer, and a history of what shapes the agents. Beside them, it keeps what went wrong and what was asked, for an agent to learn from. The rows are what the Activity page counts, filters and groups (`conversation/usage/work-done.ts`), and where the days get the helpers' tokens. They hold no words: titles come from the workspace, the last words from the activity log, and commands from the record. The history is read by nothing yet.

Both are in Core's own folder, `~/.workstation/core/`, which no agent can reach ([Safety](safety.md)). Nothing here waits for a model or holds up an answer: all of it is done after the answer has ended, but for noting the instructions it starts with, which takes less than a millisecond.

## A row for each answer

The table `answers` in `record.sqlite`, beside the record of what ran (`base/storage/answers.ts`, written by `conversation/usage/answers.ts` when `runs.ts` sees an answer end). A row says:

- which conversation, its project's id and name at that time, whether it was Athena, a coordinator, a worker, a helper or a plain conversation, what started it, who asked, and which schedule did;
- the model it was set to and its thinking, the agent it had become, and which Workstation ran it: a release's version, a commit, or `source`;
- how it ended (answered, stopped, failed, and the kind of failure in one word) and how long it took;
- its tokens and cost, by kind and by model, and what of them helpers inside Claude Code spent;
- whose plan or key paid, by model (`conversation/usage/ran-on.ts`): a further account of pi's is a provider of its own, and each answer of Claude Code's names its account by Workstation's number for it, never by an address. Where several took turns, each has what its own answers counted. What is left, such as the helpers' part, is nobody's. Rows from before this say nothing of it;
- how often a model was asked, each tool's calls and how many failed, and the names of the skills it read and the agents it started;
- each part of its instructions, by hash and length.

It holds no word of the conversation: no message, title, command, path or error text. The first and last entry's numbers lead to the text while it is there.

A summary of older messages made by itself is a row with no steps. An answer that Core was stopped in counts from when Core came back.

A deleted conversation keeps its rows. The table `conversations` also has every conversation's project, and stays when one is deleted, also one with no rows. Those deleted before there was a table are not known.

A row is about 1 KB, so 25 answers a day make some 10 MB a year. After 100,000 rows the oldest go.

## What went wrong, and what was asked

Athena should be able to say why something failed, what would have helped, whether a question was worth asking, and which of Workstation's limits cost more than they protect. So these are kept too, in the same file, and the `trace` tool reads them. It only reads: no agent changes a line, and nothing here opens a guard.

- **Why a step failed.** A line of the record ([Safety](safety.md)) for a step that failed, was refused or was stopped has the end of what it said, up to 3,000 characters. Where a guard was in the way the line names it (`heldBy`): the fence, the sandbox, the project's network, a switch, a hook, the person's no. That is told from the guard's own words (`conversation/runs/held-by.ts`), also where the command itself ended well.
- **Steps of helpers inside Claude Code** are lines as well, with the helper's name, from the hooks Claude Code asks before and after each step. Learning does not count them, so its numbers from before stay comparable.
- **Each question to the owner** (`base/storage/asked.ts`): the title, the message, the choices with their reasons, the answer, the note, and when it was asked and settled. One that was never answered or was answered in the chat is there too. The workspace itself keeps only the newest 50 settled ones, for the cards. Those were taken over when this began, without their notes. What is typed for a secret is never in it.
- **Core's own warnings**, such as a hook that threw. Clearing them in Activity takes them from view, not from here.

`trace` shows them as `failed`, `refused`, `asked` and `errors`, on Claude Code and on pi alike. An agent sees those near it, as with traces; Athena sees all. `failed` begins with how often each tool went wrong in 30 days, and shows with each step the next call of the same tool that worked there within an hour. That call may have been the way past it, or something else: the run says.

Secrets are masked and what looks like a key is hidden. The record keeps 200,000 lines, the questions 20,000 and the warnings 5,000.

What this leaves open: only what was tried is known. A tool an agent was never given, or a step it left out because its instructions say so, leaves no line. Reasons begin with the version that first kept them.

## Helpers inside Claude Code

Claude Code's output tells only what the conversation itself spent. Each of its helpers has a session file of its own beside the conversation's, where every answer has its numbers (`models/claude-code/helpers/helper-usage.ts`). When an answer ends, Core reads the files that grew, adds what is new to the conversation's own usage under the model that spent it, and remembers in the table `helpers` how far it got, so nothing counts twice. The same tokens count toward the subscription.

Helpers count from the day a Workstation with this first ran, not before: their earlier tokens belong to days that are over. That day has `helpersFrom` in `GET /api/usage/days` when days before it were counted and a helper has spent something since. The Home widget says it there, so that the jump is not taken for a rise.

## History

`history/` is a git repository of plain files (`base/storage/history.ts`, filled by `conversation/changes/history.ts`):

| Path                          | Holds                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| `instructions/`               | The parts of the instructions answers ran with, a project's own under `projects/<id>/`                  |
| `notes/`                      | Athena's notes and each project's                                                                       |
| `folder/`                     | From the owner's folder: the `.md` files of `coordinator/`, `skills/`, `agents/` and `settings/prompts/`, and each project's `lead.md` |
| `settings/`                   | This computer's settings, the switches for everywhere, and each project's                               |

Core looks two seconds after an answer or a changed setting and commits only when something is different, whoever changed it. That is apart from Keep versions, which commits in the owner's own folder, only what agents changed, and can be off. A part's hash in a row is git's own, so `git cat-file -p <hash>` gives the text that answer ran with.

Of the state of things, the place and a conversation's own instructions, a row has the length and hash, and the history nothing: they change all the time or are part of the conversation.

What keeps secrets out:

- Every text goes through the mask for saved secrets, and what looks like a key is hidden.
- Of the settings, only switches, choices from a list and names of models go in. Free text, such as a path or a command, does not, nor do a project's folders, sites, commands and computer, or anything of a studio's settings.
- Links are not followed.

When the repository is over 200 MB, a new one begins and the old one is kept as `history-before`, until the next time.

Backups have both. A restore, as for the record, leaves those that are there alone.
