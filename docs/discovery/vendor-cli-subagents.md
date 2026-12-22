# Vendor CLI sub-agents

> **Removed on 2026-12-22.** At Rajesh's word Workstation no longer hands work to coding agents installed on the machine (Claude Code, Codex, Antigravity): the adapters, the delegation order, the `agents.external` setting and `runs_on` profiles are gone, and the `agent` tool starts only Workstation's own agents. The setting had been off by default and unused. This note stays as a record; the last version with the code is `46da93d`.

Handing work to Claude Code, Codex and Antigravity, and what a first test of the three showed.

> **Safety finding.** In print mode (`agy -p`), Antigravity ran a command and overwrote a file outside its working folder without asking. Print mode approves actions by default, and the local Antigravity settings allowed access outside the workspace. Do not use one-shot Antigravity on real work until both are tightened. See [Sandboxing and permissions](sandboxing-and-permissions.md).

## What we agreed

Confirmed by the owner on 2026-12-08:

- Claude Code, Codex and Antigravity are only ever sub-agents of the orchestrator built on Pi Durable.
- Each is managed through its own custom tool in Pi Durable. An agent gives its instructions to the tool.
- The tool talks to the CLI in both directions. Whatever the CLI needs as input, such as an approval or an answer, is forwarded to our interface, where you decide.
- Waiting for a sub-agent should not spend tokens on saying it is still busy.

**How the tool question was settled:** the owner first imagined launching the CLIs with the bash tool, with a separate tool as a possibility. The project chat had earlier noted an adapter extension and not plain bash. After the test below, the owner agreed to custom tools, since answering a request needs a live two-way connection.

## Token cost

Suggestions and findings, not agreed.

- The two-way channel itself costs no tokens.
- Tokens are spent inside the CLI agent, in our orchestrator when it is involved, and when results are handed back.
- A session has a fixed starting cost. A trivial hello on Codex took about 38,000 input tokens. Reuse or resume a session instead of starting a new one for each small task.
- Hand back a final answer or summary. Keep the full stream in the stored event log.
- Let rules in the host answer approvals where they can, with no model call: allow reading inside the project, refuse writing outside it, and ask you about anything unusual.
- Show usage for each run. All three report tokens, and only Claude Code reports a cost.

## Choosing which agent gets a task

**The owner's view:** subscription limits are a separate problem that higher plans can solve, so they are not a worry for now.

**The owner's idea:** if possible, know how much usage is left, checking on demand when something stops or is interrupted rather than continuously, and use rules to decide which CLI agent gets which task, depending on which are available. If one is busy or out of usage, switch to another, after telling you and asking.

**Not yet known:**

- Whether each CLI reports its remaining usage at all. Unverified.
- What the routing rules look like, and how availability is detected.
- What happens to a half-finished task on a switch. The other CLI cannot take over the session, so it would start from a written handoff summary (suggested). See [Memory and agent handoff](memory-and-agent-handoff.md).

## What the test showed

Run on 2026-12-08 with tiny prompts in a temporary folder: Claude Code 2.1.337, Codex 0.174.0, Antigravity (`agy`) 1.5.25 and Pi 1.8.0.

All three run without a terminal and return structured results. A hello answer took about 2 to 4 seconds on Claude Code, 8 on Codex and 10 on Antigravity.

| Topic          | Claude Code                                        | Codex                                  | Antigravity                |
| -------------- | -------------------------------------------------- | -------------------------------------- | -------------------------- |
| Event stream   | system, assistant, user, result                    | thread, turn, item                     | init, step_update, result  |
| Reports        | Tokens and list-price cost                         | Tokens                                 | Tokens                     |
| Bad model      | Exit 1, but subtype `success` with `is_error` true | Exit 1                                 | Exit 1                     |
| Answer schema  | `--json-schema`, returned as `structured_output`   | `--output-schema <file>`, last message | `--json-schema`            |
| Resume         | `--resume`                                         | `exec resume <id>`                     | `--conversation`           |
| Ctrl-C signal  | Exit 0, result marked as error                     | Exit 1, no final event                 | Exit 1, interrupted result |
| Needs approval | Denies, and lists `permission_denials`             | Rejects, item fails, exit 0            | Often just runs it         |

"Needs approval" is the one-shot mode. An explicit ask rule in Antigravity is denied automatically. A terminate signal gave no result from Claude Code or Codex.

An exit code alone does not say whether the work succeeded.

## Two-way modes

Each tool has a mode where the host can answer approval requests.

| Tool        | How                                                                                                                                  | Approval requests            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| Claude Code | `claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode manual --permission-prompt-tool stdio` | `can_use_tool`               |
| Codex       | `codex app-server`, starting a thread with `approvalPolicy` `on-request` and `approvalsReviewer` `user`                              | `requestApproval` events     |
| Antigravity | `agy acp`, its own ACP mode                                                                                                          | `session/request_permission` |

A refusal from the host was honoured. Claude Code took a second prompt in the same process. Antigravity cancels with `session/cancel`. The `stdio` value for Claude Code is not listed in its help, so pin the version.

Separate ACP adapters exist for [Claude Code](https://github.com/agentclientprotocol/claude-agent-acp) and [Codex](https://github.com/agentclientprotocol/codex-acp). They were not tried.

## Suggested from the test

- The adapter uses each tool's two-way mode, not one-shot print mode, so requests reach our approval list.
- We keep our own event format, because the shapes differ. Even streamed input differs: Antigravity expects `{"event":"user"}`, unlike Claude Code.
- Each sub-agent runs in its own process group or cgroup, which is cleaned up when it ends.

## Gotchas

- Interrupting a Codex turn ended the turn but left its command running until the app server exited.
- Force-killing Claude Code left its shell command running on its own.
- Pi's bash tool returned at once for a background command, which outlived Pi. A long command in the foreground was not tested.
- Codex refuses folders that are not git repositories without `--skip-git-repo-check`.
- When Antigravity resumes, its turn count, usage and duration are totals for the whole conversation.
- Pi used a `claude-code` provider for its one test prompt.

## Limits of the test

Only refusals were tested, not approvals. Hooks and sandbox options were not tested. The test conversations are still in each tool's history.

Still unproven: approving a request and seeing the work carry on, long-running work, and clean shutdown. A small prototype with one CLI could test all three (suggested, no prototype agreed yet).

## Still open

- Can the two-way modes carry real work reliably?
- Can we read each CLI's remaining usage?
- ACP for everything, or each vendor's own two-way mode behind our events?
- Who cleans up processes, and how?
- How are tool versions pinned and upgrades checked?
- How do we compare usage when only Claude Code reports a cost?
- What are the routing rules between CLI agents?
