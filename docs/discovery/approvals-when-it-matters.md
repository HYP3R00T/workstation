# Approvals only when it matters

How Pi Durable is shown pausing a tool call, parking it while you keep talking, and resuming on your answer, and what Workstation should change. Companion to [Permission models research](permission-models-research.md) (which read the Durable source) and [Notifications and approvals when away](notifications-and-approvals-when-away.md).

## Source and labels

Two IndyDevDan videos, transcribed locally with `hex` and frame-checked with ffmpeg (transcripts and frames are in `~/tmp/durable-videos/`, outside the repo):

- "Pi Durable PROACTIVE Agents: Jev Triggers My ON-CALL Pi Agent" (35 min).
- "My Jev Pi Durable Agent CURATES News: HYPE, FACT, or SIGNAL" (22 min).

**SEEN** means visible or spoken in the video. **INFERRED** means our reading of it, or of the Durable docs, not shown. No source code is shown in either video, only the UI, so how the mechanism works internally is INFERRED from the earlier source research.

## Answer first

- **The video shows one real approval: a production deploy.** Everything else the agent did (reading logs, querying events, writing a fix and tests, updating the incident) ran with no prompt. This is the pattern Rajesh wants: ask rarely, at the consequential step.
- **The parked approval is just a card in the conversation.** The user can leave, reload, or open it from another client, and it is still there. The agent is not running while it waits.
- **Approving is bound to one exact action.** The deploy "can only be called fully to production one time", so the approval cannot be replayed.
- **The chat box is live under a pending card, but the video never uses it there.** The "Talk to the INC-0001 agent" box, with a Follow-up mode and an Interrupt checkbox, sits right under the card the whole time it is pending. He types nothing in it until after he has declined, and what Follow-up or Interrupt would do to a parked approval is never shown or explained. So the layout invites chatting while parked, but the behaviour is not on screen. That behaviour is what Workstation has to design.
- **The video shows no policy.** One tool is gated, by design, by the app author. Nothing decides what counts as risky. That is the gap for a far larger system.

## What was SEEN

### 1. The deploy approval (on-call video, about 2:40 to 3:50)

- A classifier called Jev watches a stream of log rows. An error spike becomes an incident and starts a Durable agent that walks detect, investigate, root cause, fix, ready for review. The agent worked alone until it reached "deploy".
- The deploy tool shows as `running` in the transcript, and a card appears under it: **"Deploy waiting for your approval"**, tagged `durable task #55`. It carries a plain-language summary, the commit and target ("307f1bd on incident/inc-0001 to checkout-api production"), the diff stat (2 files, +14 −2), and two buttons: **Decline** and **Approve deploy**.
- The card is yellow-bordered and sits inside the transcript, between the `deploy ... running` row and the chat box. The chat input ("Talk to the INC-0001 agent…") is directly below it, with a **Follow-up** mode selector (a dropdown, left on Follow-up throughout) and an **Interrupt** checkbox (never ticked). A footer line reads "Closing this window never interrupts the agent."
- While the card is pending (about 3:00 to 3:35 on screen, with a cut to the title card in between), he only moves the pointer over the card and then clicks Decline. The chat box stays empty and unfocused. Nothing is typed, and the Interrupt checkbox is never touched.
- The narrator says "it worked for me, then it waited" and that the agent was "rudely interrupting" only because this was important.

### 2. Decline and reload

- Clicking **Decline** shows a toast, "Deploy declined. Nothing shipped.". The card disappears and the `deploy` row in the transcript changes from `running` to `Done` (not an error). The agent then starts a new turn (shown as `Working`, turn #58) and posts: the engineer declined the deploy, nothing has shipped, it will wait for direction and "won't call deploy again unless you ask". No restart is needed, the same conversation carries on.
- The narrator reloads the page and "all the state persists": the declined deploy row and the agent's reply are still there. The state is on the server, not in the browser tab.
- With the chat box now free, he types "summarize issue, show code diff" (shown as `YOU #59`). The agent runs a `bash` call (`git diff main..HEAD`) and answers with what broke, the cause, the scope and the fix, ending "The diff is above. I'll deploy only if you ask." So a declined approval turns into a normal conversation. Typing happened only after Decline, once the agent was idle.
- Later he types "classic issue. lets deploy to prod" (`YOU #67`). The agent calls `deploy` again (turn #70) and a **new** card appears, tagged `durable task #72` (the first was #55). Its summary is reworded ("small guard, member discounts unchanged, full suite 9/9 passing") but the commit, target and diff stat are the same. He clicks Approve deploy, the row goes to `Done`, and the agent reports the commit is live and that it checked live traffic (3 guest checkouts, 0 errors).
- The numbers on `YOU`, `AGENT` and `durable task` look like one shared event counter, not separate counts. Each new ask is a new task, and the declined one is not reused.
- Follow-up versus Interrupt is never demonstrated. The queued message in section 3 is the only hint of how a message typed during a busy agent is treated.

### 3. Detached clients

- The agent runs on a Mac Mini (and on cloud sandboxes). The browser and a terminal UI are only clients, and both show the same session. A message typed in one appears in the other, and is shown as **queued** while the agent finishes its current step, then handled.
- The network panel lists devices, workspaces and agents. A fork copies an agent onto another device.

### 4. Approval as a step in a job (the tasks tab)

- A "Release check" job is listed with a **needs approval** badge and five phases: Plan, Gather, Approve, Publish, Verify. Gather is a sub-agent that runs `git log`, `git status` and `head README.md` with no prompts. Approve reads "Wait for a person to approve publishing".
- The card there says "Approve & continue" or "Decline". Each phase saves a checkpoint, and the UI says a restart "resumes the current phase". Interrupting the chat leaves a background job running.

### 5. Tools are individually labelled and switchable

- The tools tab lists each tool with a tag: **replay safe** or **interrupt on crash**. Read-only tools are replay safe, and `bash`, `write` and `edit` are not.
- A **read-only** switch removes the write tools mid-session. The agent notices its tool list changed and corrects itself.
- Switching a safety extension off (the "dangerous mode" demo) lets `rm -rf` through immediately, with no restart.

### 6. A cheap classifier as the gate

- A `Jev damage control` extension runs a fast classifier on every `bash` call. `rm -rf` was blocked with the reason "deletion is irreversible", confidence 0.99. No person was asked, the model simply got a refusal.
- The same classifier triages the incident stream at about two rows per second, for fractions of a cent.

## What is INFERRED

- **The park is a Durable signal wait.** The card's `durable task #55` label and the "can only be called once" remark match the `beforeTool` sleep and signal mechanism documented in the source, see [Pi Durable in the research](permission-models-research.md). The video never says so.
- **The browser never holds the state.** Because reload works and two clients agree, the pending question must be stored in the task graph and the UI is a view of it. Matches the SQLite remark.
- **A declined call is a block with a reason.** The agent's message after Decline reads like the documented `block: "why"` result being fed back to the model.
- **Approvals bind to the call's arguments.** Not shown. The docs say it is possible, and the "one time" remark hints at it. Workstation should require it.
- **The decline-then-chat-then-re-ask flow is the agent's behaviour, not the engine's.** It looks like a normal follow-up turn plus a new approval, so it needed no special support. The new task number on the second card fits a fresh park, not a reopened one.
- **Follow-up probably queues for the agent's next turn and Interrupt probably stops the current step first.** The labels and the queued-message behaviour suggest this. Whether either works on a parked call (for example, whether Interrupt cancels the pending approval) is not shown. Treat it as an open question, not a feature.

## What Durable gets right for us

- Waiting costs nothing and survives restarts and client changes.
- Any client can answer, and the card is in the transcript where the context is.
- The gate is on one named tool, with a human-readable summary of the exact action, not "allow bash?".
- A decline is information for the agent, not a crash.
- Tools carry replay metadata, so a crash does not re-run something dangerous.

## Where Workstation needs more

Rajesh's rules: ask only at rare, consequential points such as merging a PR; never for reads or normal work; secrets blocked silently; pending approvals can be parked while he chats, then answered. The videos cover the first two only partly.

1. **A policy, not one hand-gated tool.** Three outcomes: allow silently, block silently, or park for a person. Defaults: reads and normal edits inside the project allow; secrets and credentials block with a reason to the agent, no question; short list of consequential actions park (merge a PR, deploy, push to a shared branch, delete outside the project, send to other people, spend money). Everything else follows the sandbox floor from [Sandboxing and permissions](sandboxing-and-permissions.md).
2. **Block by default instead of asking when unsure.** The video's classifier blocks, it does not ask. Use the same for secrets. A person is only asked about actions that are legitimate but consequential, never about things that should just not happen.
3. **Parking must not stall the conversation.** The video leaves the box open under a pending card but never shows a message sent there, so this is a design choice, not something to copy. The agent's task is asleep, the conversation is not. A new message from Rajesh starts a normal turn that can see the pending list ("you have 1 pending: merge PR 42"), and the agent can answer questions about it, re-summarise, or withdraw it. The video's queued-message behaviour only covers a busy agent, not a parked one.
4. **One pending queue across all projects.** A far larger scope means many parked items at once. Show them as one list with project, action, age and summary, answerable from any conversation or from a notification. Group duplicates, expire stale ones to "declined, nothing approved by waiting".
5. **Answer with a one-line reason.** A decline with a reason ("wait until tests pass") goes back to the agent. The video only has a bare Decline.
6. **Approve once, or approve a pattern.** The video is one-shot only. A short, explicit "always allow this kind in this project" would cut repeated asks, and is written to policy, not hidden in memory.
7. **Vendor CLI sub-agents are outside Durable's gate.** Durable only sees its own tools, see [Vendor CLI sub-agents](vendor-cli-subagents.md). The same park-and-answer card can be driven from the vendors' approval requests, as the permission research recommends, so the user sees one kind of card.
8. **Do not use a model as the only judge.** The classifier approach is fast and cheap, and fine as one layer, but secrets and merges should be plain rules. Keep any classifier verdict visible with its reason.

## Open questions

- Should "keep chatting while parked" let the agent continue unrelated work, or only talk? Needs a design decision.
- What do Follow-up and Interrupt mean for a parked call? Does Interrupt cancel the pending approval (as a decline), or only the agent's current turn? Not shown in the video.
- How long before a parked item expires, and does expiry notify?
- Who may answer when several clients are connected? Durable says the host must check senders.
