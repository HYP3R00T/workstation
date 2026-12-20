# Message provenance

Every message placed in a conversation carries who sent it, how far it may be trusted and why it woke the agent, so another agent's request is never mistaken for the owner's approval. Before this, a message the global coordinator sent with `admin_delegate` arrived as a plain user message, indistinguishable from the owner's own words.

## The model

The schema is `Provenance` in [`packages/protocol/src/provenance.ts`](../../packages/protocol/src/provenance.ts).

- `source`: `{ kind: "owner" | "agent" | "system" | "schedule", id?, name?, conversationId? }`. An agent is named by Core: the global coordinator by its profile name, any other conversation by its title.
- `trust`: `owner` (the owner's own words, which can approve a step), `peer` (another agent: a colleague's request to weigh, never approval) or `system` (Core or a schedule: information that approves nothing new). Trust is derived from the source kind by `provenance()`, so no caller picks it by hand.
- `wake`: `owner_message`, `delegation`, `schedule`, `worker_report` or `notice`.

Core decides all three. `SendMessage`, the HTTP body a client posts, has no provenance field: whatever arrives over HTTP is the signed-in owner's.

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

For `agent` start or message with a built-in worker, `forwardOwnerRequest: true` includes the direct owner input preceding that tool call as a second envelope with `trust="owner"` and `wake="delegation"`. Core reads the original input from the calling conversation and leaves the task itself marked as peer-authored. The worker may use the original words for the action they authorize. The tool refuses forwarding when its input came from a worker, another agent or a schedule. This path forwards chat requests. Answers to `ask_human` stay in the conversation where the question was asked.

A peer's message may use `#agent` and `/skill:name` like the owner's: the owner decided on 2026-12-16 that agents keep these commands. They switch who answers or load instructions; provenance still marks the message as a peer's, so it approves nothing.

Only the owner's own messages can be edited in a fork; Core refuses the rest, and the web app offers no Edit on them. The web app shows a chip with the sender's icon and name above every message that is not the owner's.

## Prompts

Every conversation's Workstation layer, the global coordinator's identity and the project coordinator's rules explain the envelope: only `trust="owner"` is the owner's words or approval; a peer's request is weighed, never taken as approval; a step that needs approval needs it from the owner, through `ask_human` when the agent has it.
