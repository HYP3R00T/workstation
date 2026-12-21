# Studio life cycle and sleep

How a studio's agent work cools down when nothing is happening, and wakes again. It builds on [Studio events and conversations](studio-events-and-conversations.md). The part that does this is described in [Runtime and background service](runtime-and-service.md).

## The idea

**The owner's idea:** like browser tabs, a studio that has nothing going on goes to sleep.

**The owner's view on other agents:** Pi Durable only covers Pi's own agents, not Claude Code or Codex. Those are only ever sub-agents. They may organise work of their own, but they are never the orchestrator. The orchestrator keeps watching them. While one is unfinished the studio is active, and when it finishes the work is taken to be done.

## Suggested states

| State  | Meaning                                                    |
| ------ | ---------------------------------------------------------- |
| Active | Something is happening                                     |
| Idle   | Nothing is happening, and the timeout is running           |
| Asleep | The agent, the studio's view and its helpers are shut down |

A starting timeout of about 15 minutes, configurable per studio.

## What counts as busy

Busy means there is unfinished work, not merely that a process is running:

- an agent run
- a sub-agent, including an outside CLI
- a render or other long job
- an approval waiting for you
- an event waiting to be handled

Suggested rules: the host keeps this as one list and checks it before sleeping. Long jobs stay on it until they finish. Sleeping must lose nothing.

## Sleeping and waking

Asleep, the stored state stays. The studio wakes when you open it, or when an event that needs action arrives, and the conversation resumes. Events that are only for information do not wake it.

## Cautions

These are suggestions, not agreed.

- Pi Durable protects only its own storage. Outside CLI processes, our event log and the studio's current state are not covered, so ours must be written to disk before sleep.
- Watching a sub-agent should be the host watching its process, which costs next to nothing. An agent that keeps checking on it spends tokens while it waits.
- A process that has exited has not necessarily succeeded. Check its result before treating the work as done.
- Waking should be quick, so the stored state and summaries need to stay small.
- Test early: put a studio to sleep in the middle of a run and wake it.

## Still open

- With one runtime serving several projects, what exactly is shut down when one studio sleeps?
- Does a pending approval keep everything awake, or only keep the request on record until you answer?
- What happens to a running sub-agent if the app or the computer closes?
