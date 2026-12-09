# Studio events and conversations

How feedback given in a studio reaches an agent, and which conversation it lands in. This continues [Projects and sessions](projects-and-sessions.md).

## Events are pushed, not polled

**The owner's view:** the reference setup looks for new changes every second. That is a bad idea, because it uses resources where it shouldn't. A long-running orchestrator might be a good idea.

So a studio pushes each event to the host, and the host wakes the agent. No polling loops.

**Suggested design:**

- The host keeps a durable, append-only event log and marks each event delivered and handled. After a crash, only unhandled events are replayed.
- Small actions are batched, or collected as a draft and submitted together, so they don't each wake the agent.
- Some events are for information only and start nothing.
- File-change notifications from the operating system are used only for files edited outside the app.
- Only events that need action wake the agent. The working assumption is a few events a minute at most.
- A slow fallback check exists only to recover after a crash.

Requests from a CLI sub-agent reach you through its tool, described in [Vendor CLI sub-agents](vendor-cli-subagents.md).

## One set of actions for studio and chat

**Suggested design:**

- A studio gesture and a chat command produce the same typed action, recorded with who did it: you, the studio or the agent.
- Precise things, such as approving or cutting a range, are actions. Loose requests go to the agent in plain language.
- The log is the history. A small current state is derived from it, so nothing has to reread the whole log.

## Which conversation gets an event

**The owner's view:** it doesn't matter which conversation receives it, as long as the agent has what it needs to connect with. Skills, instructions and preferences are available to a new conversation too. If there is no active conversation, feedback from a studio may start one, or continue an old one.

**Suggested design:** the host decides, not the studio. It resumes the active conversation if that fits, and otherwise starts a new one. A new conversation is built from what is stored: project instructions, skills, preferences, a short summary of recent work, and the unhandled events. That way it is as capable as an old one. The same memory could let a different agent take over, see [Memory and agent handoff](memory-and-agent-handoff.md).

## Each studio sets its own boundary

**The owner's idea:** a studio chooses when a new conversation begins.

| Boundary                        | Example                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| One orchestrator for everything | Suits some studios                                                                                         |
| One conversation per version    | The video studio starts a new one for version 2, so older thoughts don't pollute it                        |
| One conversation per subject    | In a social media studio, each post has its own. Refinements continue there, and a new post starts another |

Refinements stay in the same conversation. Crossing a boundary opens a new, isolated conversation within the same studio.

Starting a new conversation for every event is ruled out, since the same shared context would be loaded every time.

This refines the line in the [overview](overview.md) that chat and studio steer the same conversation: they do within one boundary, not across a whole project.

## A conversation to talk to about the whole project

**The owner's view:** one orchestrator conversation in a project that delegates work is one option, separate conversations for separate things is another, and this needs investigating.

**Suggested design:** each project has an orchestrator conversation that you chat with. It learns about the other conversations from short status summaries and tools, not their full transcripts, and can report progress or delegate. Keeping context and cost under control is a main reason for this.

## Lessons from a private reference studio shared with the owner

Worth borrowing:

- An event log whose entries explain themselves.
- Reads are free, writes are validated.
- Drafts are separate from submitted decisions.
- Notes are pinned to a version and a place in it.
- An indicator that a session is listening.

Weak spots to avoid:

- Nothing acknowledges that an event was handled.
- Readers share one position in the log.
- An approval does not record which version was approved.
- The sender is trusted on the strength of a request header.
- A person has to start the session that listens.

## Still open

- How does a studio declare its boundary?
- Is the event log kept as JSON lines first and moved to SQLite later, or SQLite from the start?
- Does Pi's Code Mode help the agent act on events? Unverified, check Pi's documentation.
- How is the summary handed to a new conversation, and who writes it?
- Pi Durable allows one writer per storage. Where does the event log live, and who writes to it?
- Each wake spends subscription usage. How much, and what limits it?
- How do you see which conversation got an event, and redirect it?
