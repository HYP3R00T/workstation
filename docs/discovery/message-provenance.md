# Message provenance

Every message placed in a conversation carries who sent it, how far it may be trusted and why it woke the agent, so another agent's request is never mistaken for the owner's approval. Before this, a message the global coordinator sent with `admin_delegate` arrived as a plain user message, indistinguishable from the owner's own words.

## The model

The schema is `Provenance` in [`packages/protocol/src/provenance.ts`](../../packages/protocol/src/provenance.ts).

- `source`: `{ kind: "owner" | "agent" | "system" | "schedule", id?, name?, conversationId? }`. An agent is named by Core: the global coordinator by its profile name, any other conversation by its title.
- `trust`: `owner` (the owner's own words, which can approve a step), `peer` (another agent: a colleague's request to weigh, never approval) or `system` (Core or a schedule: information that approves nothing new). Trust is derived from the source kind by `provenance()`, so no caller picks it by hand.
- `wake`: `owner_message`, `delegation`, `schedule`, `worker_report` or `notice`.
- `handoff`, `relatesTo` and `reference` (optional): an Athena delegation's handoff ID, the earlier handoff a follow-up continues (checked by Core to have gone to the same coordinator), and a read-only quote of the owner's message that directly preceded the delegation, copied from the stored entry with its ID.

Core decides all of them. `SendMessage`, the HTTP body a client posts, has no provenance field: whatever arrives over HTTP is the signed-in owner's.

## Storage and protocol

Every message Core places is a `workstation.user` entry in Durable's store. Its data keeps the text as written, the client ID when a client sent it, and `from`, the provenance. No migration is needed: the entry data is JSON. A `workstation.user` entry stored before provenance has no `from` and reads as the owner's, which is true of everything except `admin_delegate` messages sent before this change. A plain `pi.user` entry (what background reports and subagent tasks were stored as before) reads as `system`/`notice`.

`Item` (kind `user`) and `QueuedMessage` carry `from`, so pages, snapshots and SSE `items` and `live` events expose it.

## The envelope

The model gets each message wrapped by [`apps/core/src/provenance/envelope.ts`](../../apps/core/src/provenance/envelope.ts):

```text
<message from="agent" name="Athena" conversation="3" trust="peer" wake="delegation">
…the body…
</message>
```

Attribute values are escaped, so a name cannot add or change an attribute. In the body, anything that looks like an envelope tag (`<message`, `</message`, any case or spacing) becomes `&lt;message`, so neither an agent nor pasted text can close Core's envelope or open one of its own. The transcript shows the text as written; only the model's copy is wrapped. The echo and stub models strip the envelope so their routes and echoes keep working.

## Paths

| Path                                                                    | Source                      | Trust  | Wake            |
| ----------------------------------------------------------------------- | --------------------------- | ------ | --------------- |
| Owner's message, new conversation with a message, edit in a fork (HTTP) | owner                       | owner  | `owner_message` |
| `admin_delegate` to a project coordinator or a standalone conversation  | agent (the coordinator)     | peer   | `delegation`    |
| A schedule firing, into a conversation or a fresh one                   | schedule (its ID and title) | system | `schedule`      |
| `subagent` task, `background_agent` spawn and `message`                 | agent (the parent)          | peer   | `delegation`    |
| A background agent's answer posted to its parent                        | agent (the child)           | peer   | `worker_report` |

An `ask_human` answer is a tool result, not a message: only the owner can give one, over HTTP. Crash recovery and `/continue` resume runs and place no new message. The `delegate` tool hands a prompt to an external coding agent's CLI, outside Workstation's conversations, and is not tagged.

For `agent` start or message with a built-in worker, `forwardOwnerRequest: true` attaches a system notice with `id="owner-request-reference"` to the model's copy of the task. It quotes the verifiable earlier owner input, which the worker may use as evidence for the action the original words authorize. The transcript stores the task once as a peer message. The tool refuses a reference when its input came from a worker, another agent or a schedule. Answers to `ask_human` stay with the tool result and resume the waiting turn.

A peer's message may use `#agent` and `/skill:name` like the owner's: the owner decided on 2026-12-16 that agents keep these commands. They switch who answers or load instructions; provenance still marks the message as a peer's, so it approves nothing.

Only the owner's own messages can be edited in a fork. The web app reserves its outgoing chat bubble for the owner's messages and shows agent handoffs, worker reports and system inputs in collapsed activity rows. The rows retain the sender and the original content for inspection.

## Prompts

Every conversation's Workstation layer, the global coordinator's identity and the project coordinator's rules explain the envelope: only `trust="owner"` is the owner's words or approval; a peer's request is weighed, never taken as approval; a step that needs approval needs it from the owner, through `ask_human` when the agent has it.

## Shared questions

A question for the owner is one record in the workspace (`Workspace.questions`), keyed by the conversation and call that ask it (`questionKey`). Every view that shows it (the asking conversation, a linked worker, Athena, the Inbox) answers and saves through that key, so they share one state: `pending`, `saved` (Answer later: nothing reaches the work) or `resolved` with how. Core keeps a channel open on every conversation with a waiting question, so the record follows the call through restarts, and marks it resolved when the call stops sleeping. An answer to a resolved question, or a second answer while one is being delivered, is refused with 409.

A coordinator that asks about a background worker's reported question sets `agent` on `ask_human`. Core checks that the agent belongs to it and that its last report left a question open, and refuses a second open question for the same worker, so one answer cannot resume it twice. Core then holds the record itself (`detached`): the call returns at once and the coordinator keeps working, so Athena's handoffs, the owner's messages and other workers' reports run instead of queueing behind the question. On the owner's answer Core sends the worker one attributed coordinator message through the agent's message task, with Core's record of the owner's answer attached as an `owner-request-reference` notice; the message says when a hold or a refusal is not an approval. The message task carries the question's key, so a retry finds it and does not send it twice, and a passive `workstation.question-answer` notice tells the coordinator what was decided. A held question whose worker stops is resolved as no longer waiting. A linked question asked before this change still waits in its call and is answered the old way.

An owner message typed while a question waits sets the question aside only in a conversation of its own. In a project coordinator's or a worker's conversation, and for a saved or worker-linked question, it waits its turn and settles nothing. Athena saves, reopens and answers questions in chat with `admin_questions`; an answer there needs the owner's own message directly before the call and carries their words to the waiting work.

A project coordinator's `admin_update_project` `report` posts a `workstation.project-update` entry to Athena's chat without starting her turn. The entry carries the update as a peer message from that coordinator, so Athena's model reads it on her next turn. Core links it to the handoff the coordinator is working on (or the owner's own message to it), keeps one update per request and outcome, refuses a blocked update after a completion, and refuses a blocked update while one of the project's questions waits, since the card is that update.
