# Asking a human with Pi Durable: decline, discuss, ask again

How an agent can ask for a human decision, how the human can decline, talk it over with the agent, and be asked again, using what Pi Durable already has. Written 2026-12-09 from the source of `earendil-works/pi` (shallow clone, commit `10724db`, 2026-12-08). Builds on [Permission models research](permission-models-research.md) and [Approvals only when it matters](approvals-when-it-matters.md), which are not repeated here.

## Answer first

- **Update 2026-12-09, later:** Rajesh dropped operational approvals (no permission gate, as in Pi). The part that now matters is [Input requests](#input-requests-not-permissions): Pi has text, single choice and yes or no but nothing durable and no multi-select, Durable has the waiting but no question types, so a durable `ask_human` tool is a small build of ours. The gate sections below stay as an option.
- **Decline, discuss, ask again needs almost no new engine.** Durable's gate already turns a decline into a result the model reads, and a new call is a new question. What we build is a small extension (a gate and a card record) plus the screen.
- **Do not keep the card open while you talk.** A parked call holds up its whole tool round, and messages typed meanwhile only queue (README, "Busy conversations"). So declining is how the conversation reopens. The decline carries your reason, or "I want to discuss this", and the run ends. You then chat normally.
- **"Pop the question again" is just the agent calling the tool again.** It becomes a new tool task with fresh signal keys, so the old decline cannot answer it. The new card shows the new exact arguments.
- **Four outcomes fit one signal:** approve, decline with a reason, answer (for plain questions), and edit (approve with changed arguments). Details below.
- **Two things Durable does not do for us:** it stores no text for the question (only keys and a deadline), and it has no policy for what counts as risky. Both are ours to write.

## Labels

**SOURCE** means read in the file named. **INFERRED** means our reading, not stated. Paths are under `packages/durable` unless noted.

## What exists

| Piece                   | What it does                                                                                                                                                                          | Label                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `beforeTool` hook       | Returns nothing (run), `{ block: "why" }`, `{ sleep: { signals, until } }`, or `{ arguments }` (rewrite). First block or sleep stops the chain.                                       | SOURCE `src/harness/types.ts` (`ToolHooks`), `src/harness/tool.ts` (`call` phase) |
| Block reaches the model | A block settles the call as an error result, text `Tool call blocked: <reason>`, so the reason is read by the model.                                                                  | SOURCE `src/harness/tool.ts` (`harnessError("blocked", ...)`)                     |
| Park and wake           | A sleeping gate holds no process. Every wake runs the whole `call` phase again, every hook included, so gates must be idempotent and memoize deadlines with `api.memo`.               | SOURCE `README.md` "Gates before a tool runs"                                     |
| Answer delivery         | `harness.signal(taskId, Signal, key, value)` returns `delivered`, `duplicate`, `invalid`, `closed`, `not_found`. Early answers are kept. One wait per key. Nothing checks the sender. | SOURCE `README.md` "Signals", `src/signals.ts`                                    |
| Deadline                | `until` wakes the gate with `state.kind === "expired"`, and a late answer is refused as `closed`.                                                                                     | SOURCE `README.md`, example `test/examples/44-approval-gate.ts`                   |
| Parking tools           | A tool's `execute()` may return `{ kind: "sleep", signals, checkpoint }`. It runs again on wake with `api.wake` and `api.checkpoint`. `cancel` cleans up if stopped while parked.     | SOURCE `README.md` "Tools that park", `src/harness/parks.ts`                      |
| Replay safety           | A tool declares `replay: "safe"` or `"unsafe"` (default unsafe). A crash reruns only safe ones. A restart while parked runs no tool code at all.                                      | SOURCE `src/harness/tool.ts`, `README.md`                                         |
| Durable state           | Signals, deadlines, the call slot and the transcript are stored. The question text is not: "Durable stores no description of what a sleep waits for, only its keys and deadline".     | SOURCE `test/examples/39-ask-a-person.ts` comment                                 |
| Chat meanwhile          | Steers wait for the current tool round, follow-ups for the run's end. A write with only `kind` and `data` shows in the transcript at once but the model does not see it.              | SOURCE `README.md` "Busy conversations"                                           |
| Pi coding agent UI      | `ctx.ui.select`, `confirm`, `input`, `editor`, and over RPC `extension_ui_request` and `extension_ui_response` with an `id` and optional `timeout`.                                   | SOURCE `packages/coding-agent/docs/extensions.md`, `docs/rpc-extension-ui.md`     |

The coding agent's `ctx.ui.confirm` is an in-process await. A restart loses it, and the RPC form is not stored anywhere. It is useful as a vocabulary (select, confirm, input, editor), not as the mechanism. Our mechanism is Durable's, which survives restarts. Its `examples/extensions/question.ts` and `questionnaire.ts` show an agent-callable ask tool with a "type something" option, again in memory only.

## How the flow works

1. **The agent calls a gated tool**, for example `deploy`. A new tool task starts.
2. **The gate decides whether to ask.** Our policy function sees the call. If it needs no human, it returns nothing and the tool runs.
3. **The gate parks.** It writes the card record (summary, exact arguments, task id, key, deadline) to our own document, once, then returns `{ sleep: { signals: [Decision.key(digest)], until } }`. The slot shows `sleeping`. A restart changes nothing.
4. **You decline** from the card. The host calls `harness.signal(taskId, Decision, key, { outcome: "decline", reason })`. The gate wakes, reads the value, and returns `{ block: reason }`. The model sees `Tool call blocked: <your reason>`. The card record is marked declined.
5. **The agent replies and the run ends.** The conversation is idle. You ask questions, it reads files, explains, changes the plan. Plain chat, no special support.
6. **You say "ask me again".** The agent calls the tool again. This is a new tool task, so its signal keys are new (signals are delivered to a task id) and the old decline cannot answer it. The gate parks again with a new card showing the exact arguments of this call. INFERRED from the signal API, which addresses a task id, and from the stated "other arguments, another question".
7. **You approve.** The gate returns nothing and the tool runs. After that `beforeTool` never runs again for that call, so the approval is spent. Calling the tool a third time asks a third time.

## Outcomes

One signal kind, with a tagged value so the gate stays small:

| Outcome          | Signal value                     | Gate returns                                                   | Model sees                                                                                                                                                                                                  |
| ---------------- | -------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Approve          | `{ outcome: "approve" }`         | nothing, tool runs                                             | the real result                                                                                                                                                                                             |
| Decline          | `{ outcome: "decline", reason }` | `{ block: reason }`                                            | `Tool call blocked: <reason>`; put "do not retry until the user says so" in the text we write                                                                                                               |
| Edit and approve | `{ outcome: "edit", arguments }` | `{ arguments }`, then the tool runs                            | the result of the edited call. SOURCE: returned arguments are applied and re-validated (`src/harness/tool.ts`). The README warns a later hook may rewrite arguments after approval, so keep this gate last. |
| Answer           | `{ outcome: "answer", text }`    | for a question tool, the answer is the tool result (see below) | the text                                                                                                                                                                                                    |
| Expired          | none; the deadline passes        | `{ block: "No answer within <time>" }`                         | the same block text                                                                                                                                                                                         |

Decline needs no separate "discuss" outcome. A reason such as "not yet, I want to understand the rollback first" does the job, and the card can offer it as a button that fills the reason.

For a plain question (no tool to gate), use a small `ask_human` tool that returns a park on `Decision.key("answer")` and returns the answer as its result on wake (SOURCE `README.md` "Tools that park", example `40-tool-waits-for-webhook.ts`). It should be replay safe, because a restart while parked runs no tool code anyway and a crash before the park only repeats the card write. The card write must be idempotent either way.

## Input requests (not permissions)

Rajesh dropped operational approvals, as in Pi, and wants the agent to ask for input: free text, options with reasoning, pick one, multi-select, yes or no, shown as a UI. What exists, from source:

| Input type             | In Pi coding agent                                                                                                                                                                                  | In Durable                                                                                     | Label                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Free text              | `ctx.ui.input(title, placeholder)`, `ctx.ui.editor` for long text                                                                                                                                   | nothing                                                                                        | SOURCE `packages/coding-agent/docs/rpc-extension-ui.md`                                                |
| Pick one               | `ctx.ui.select(title, options)`, options are plain strings                                                                                                                                          | nothing                                                                                        | SOURCE same file                                                                                       |
| Yes or no              | `ctx.ui.confirm(title, message)`                                                                                                                                                                    | nothing                                                                                        | SOURCE same file                                                                                       |
| Options with reasoning | not in the protocol; the example tools `examples/extensions/question.ts` and `questionnaire.ts` give each option a `label` and a `description`, plus "Type something" and several questions in tabs | nothing                                                                                        | SOURCE the example files                                                                               |
| Multi-select           | none anywhere (the questionnaire's "multiple" means several questions, not several answers)                                                                                                         | nothing                                                                                        | SOURCE, searched the examples and docs                                                                 |
| Custom UI              | `ctx.ui.custom()` needs a real terminal; in RPC mode it returns `undefined`                                                                                                                         | nothing                                                                                        | SOURCE `rpc-extension-ui.md`                                                                           |
| Durable                | none of these dialogs are durable: they are in-process awaits, and the RPC request is a stdout line waiting for a stdin reply with the same `id`, so a restart loses it                             | the only primitive is a park on a signal; there is no UI request type, no schema for questions | SOURCE `README.md` "Signals"; the in-process part is INFERRED from "block until the client sends back" |

So Pi has the vocabulary (input, select, confirm, editor) but no multi-select and no reasoning field in its protocol, and none of it survives a restart. Durable has the waiting but no question types. The MCP package only lists an `elicitation` capability field and has no implementation (SOURCE `packages/mcp/src/protocol/types.ts`).

**A durable `ask_human` tool is therefore ours, and small.** One tool, one question schema, one answer schema, all JSON:

- **Question** (the tool's arguments, which the model writes): `{ title, message?, kind: "text" | "single" | "multi" | "confirm", options?: [{ id, label, reason? }], allowOther?, defaultId?, deadline? }`. `reason` is the agent's argument for that option, shown under it.
- **Answer** (the signal value): `{ outcome: "answered", value }` where value is a string, an option id, a list of ids, or a boolean, with optional `note`; or `{ outcome: "declined", note? }`; or `{ outcome: "discuss", note? }` to say "let's talk first".
- **Flow:** the tool writes the card record (the question as arguments, so it is already in the transcript), returns `{ kind: "sleep", signals: [Answer.key("answer")], until }`, and on wake reads the signal and returns it as the tool result (SOURCE `README.md` "Tools that park", example `40-tool-waits-for-webhook.ts`). The card is a view of the stored arguments, so it survives reloads and any client can answer through `harness.signal()`. Validate the answer against the question (a known option id, at most one for `single`) in the host before delivering, since Durable only checks the signal schema.
- **Who renders it:** our UI maps `kind` to a widget. Single and multi are the same list with radio or checkbox. Nothing in Pi or Durable needs to change.
- **The same chat limit applies:** while the call is parked the conversation's other messages queue. "Discuss" ends the call with a note, you talk, and the agent asks again.

## What the boundary is

Two settings decide what asks and what outcomes exist, and both are ours:

- **What asks:** one function `needsHuman(call)` inside the gate. Today the source offers nothing here (the sample uses `isRisky`). It should read the rule engine from [Permission models research](permission-models-research.md): the tool, its arguments, the level, and "always allow" entries. A gate that never asks is simply a gate that returns nothing.
- **What outcomes exist:** the signal schema. Adding "approve for this session" is a new outcome tag plus a rule written by the host, not a Durable change.

## What we must build

1. **The gate extension** (about 40 lines, shaped like `test/examples/44-approval-gate.ts`): policy check, idempotent card record, park, read outcome, block or rewrite.
2. **A canonical digest of the arguments** with sorted keys. The sample's digest is not canonical ("sorting keys is left out" in the example).
3. **The card record.** Durable keeps no question text, so the host stores summary, exact arguments, task id, key, deadline, status and the decline reason in its own document, and the screen reads that.
4. **The card UI** with Approve, Decline with a reason, Edit, and an answer box, calling `harness.signal()`. Authenticate the caller, because Durable does not.
5. **An `ask_human` tool** for questions that gate no tool.
6. **A prompt line** telling the agent: after a decline, discuss and wait, and ask again only when told.

## Risks and open points

- **A parked call blocks chat.** INFERRED from "steers are placed after the current tool round". Not tested by us. If Rajesh wants to chat with the card still open, the alternative is a non-blocking ask: the tool returns at once with "approval requested", an owned task waits for the signal, and the outcome comes back as a follow-up the host admits into the conversation (pattern in `README.md` "Work at the end of a run", "Results for the model", and example `22-subagent-background.ts`). More to build, and the agent must cope with an answer arriving later. Not recommended for the first version.
- **The model can ask again without being told.** A prompt line helps, but only a rule stops it. A cheap one: the host records declines per digest and the gate adds a note, or blocks, until your next chat message. This is a policy choice for Rajesh.
- **Experimental package.** Durable is labelled experimental, with breaking changes in 9 of 17 releases since 1.0.0 (noted in project memory). Pin the version and keep the gate small.
- **Vendor CLIs** are outside this mechanism. Their prompts go through the adapter and the host rule engine, as in the permission research, not through a gate.
- **Not run.** Nothing here was executed. Example `44-approval-gate.ts` runs the approve, deny and expiry paths with a fake provider and is the first thing to try.

## Questions for Rajesh

- Is "decline to talk, then ask again" enough, or must the chat work while the card stays open?
- After a decline, should the agent be blocked from asking again until you write, or trusted to wait?
- Should "edit" ship in the first version, or only approve and decline?
