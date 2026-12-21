# Permission models research

What each agent lets itself do without asking, and what a host can do about it. Written 2026-12-09 to feed the design of Workstation's own permission levels. It builds on [Sandboxing and permissions](sandboxing-and-permissions.md), [Vendor CLI sub-agents](vendor-cli-subagents.md) and [Notifications and approvals when away](notifications-and-approvals-when-away.md). Nothing here is decided.

## Answer first

- **Pi has no permission system and no YOLO mode, because it is always YOLO.** Its own docs say it "does not ask for approval before every tool call" and that its sandbox story is "run it inside a container or VM". There is no flag to turn approvals off, since there are none to turn off. The only things to reuse are hooks that let an extension gate a tool call.
- **Pi Durable already has the approval mechanism we need, minus the rules and the screen.** A `beforeTool` hook can block a call or park it until a person answers. The parked call survives restarts, has a deadline, binds the answer to the exact arguments, and treats a second answer as a harmless duplicate. This matches what we already wrote about approvals when away. What Durable does not have is any policy: what counts as risky, who may change it, and what you see.
- **The vendors disagree on names but agree on shape.** Every one has a mode ladder from "ask for everything" to "ask for nothing", rules that follow deny, then ask, then allow, and a "skip everything" switch that its own docs say to use only inside an external sandbox. All four also have a two-way channel where a host can answer approval requests, which is the one we agreed to use.
- **Recommendation: one policy engine in the host, vendors always in "ask" mode behind it.** The adapter answers each vendor's approval request from Workstation's rules, with no model call, and shows you only what the rules cannot decide. Vendor YOLO flags are never passed. A real sandbox is the floor under all of it, because the vendor prompts only cover what the vendor thinks is worth asking about.
- **Antigravity is the weak link.** Its documented behaviour and our test disagree (see below), so treat it as unsafe until it runs under a sandbox profile we wrote.

## How this was checked

- **Pi and Pi Durable:** read from source, repository `earendil-works/pi` at commit `10724db`, 2026-12-08, `pi-durable` 1.8.0. Examples in the docs were read, not run.
- **Codex:** read from source, `openai/codex` at commit `7c52ddd`, 2026-12-09. The official docs site was not reachable from the research environment, so documented defaults are unconfirmed where noted.
- **Gemini CLI:** read from source and docs, `google-gemini/gemini-cli` at commit `47337ee`, 2026-12-08.
- **Claude Code:** official documentation pages at `code.claude.com`, fetched 2026-12-09. The binary is closed source, so behaviour beyond the docs is unverified.
- **Antigravity:** official docs at `antigravity.google`, read through a summarising fetch tool, so wording may be paraphrased. The CLI is closed source. Everything about it is **partly unverified**, and the docs have gaps (headless and ACP approvals).
- **Nothing was installed or run.** Our own 2026-12-08 test results come from [Vendor CLI sub-agents](vendor-cli-subagents.md).

Labels used below: **verified** means read in source or in the quoted doc. **Unverified** means inferred, summarised second-hand, or contradicted by something else.

## Pi

### Is there a YOLO mode?

No, and the term does not appear anywhere in the repository (searched all packages and apps). Pi is what other agents call YOLO all the time:

- The repository README says Pi "does not include a built-in permission system for restricting filesystem, process, network, or credential access" and runs with the permissions of the user who launched it.
- The coding agent's security page says "it does not ask for approval before every tool call" and that "watching the transcript, using project trust, and reviewing changes do not create a security boundary".
- `SECURITY.md` lists "local code execution or sandboxing behavior" as out of scope: "the Pi coding agent intentionally does not have a sandbox".

So the answer to "what does Pi's YOLO mode do" is that Pi's default is the unrestricted behaviour that other agents hide behind a scary flag.

### What Pi does offer

| Mechanism                     | What it is                                                                                                                                                            | Is it a security boundary?                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `--tools` / `--no-tools`      | Choose which tools the model is offered, for example `--tools read,grep,find,ls` for a read-only run. Defaults are `read`, `bash`, `edit`, `write`.                   | No. It narrows what the model is told it can use. |
| Project trust                 | Asks whether to load a folder's `.pi` settings, extensions and skills. Saved in `~/.pi/agent/trust.json`. `--approve` and `--no-approve` decide it in automated runs. | No. Pi says so itself.                            |
| `tool_call` extension event   | An extension handler sees every tool call before it runs and can return `{ block: true, reason }` or change the input.                                                | Only as strong as the extension and the process.  |
| `ctx.ui.confirm/select/input` | The dialog an extension uses to ask you. In print and JSON mode there is no UI, and the shipped `permission-gate` example blocks by default there.                    | No.                                               |
| RPC `extension_ui_request`    | In `--mode rpc`, those dialogs become JSON messages on stdout that the host answers with an `extension_ui_response`. A `timeout` makes the agent resolve by itself.   | No, but it is the programmatic hook for hosts.    |
| Containers and micro-VMs      | Plain Docker, Docker Sandboxes, OpenShell, or the Gondolin extension that routes only the built-in tools into a local micro-VM.                                       | Yes, the only real ones Pi documents.             |

Shipped example extensions show the intended pattern: `permission-gate.ts` (confirm before `rm -rf`, `sudo`, `chmod 777`), `protected-paths.ts` (block writes to `.env`, `.git/`, `node_modules/`) and `confirm-destructive.ts`. They are examples with hard-coded patterns, not a policy system.

### Pi Durable

Durable is the runtime we plan to build on, and it has the gate we need. Verified in `packages/durable/README.md` and `docs/spec.md`:

- **A gate before a tool runs.** `hook(ToolTask, { beforeTool })` receives the call and returns nothing (let it run), `{ block: "why" }` (refuse, with a reason the model sees), or `{ sleep: { signals, until } }` (park the call).
- **A parked call costs nothing.** It holds no process and no tokens. It survives a restart. It appears as `sleeping` in the task graph, and `harness.wake()` tells a host when something is due.
- **The answer is a signal.** The host delivers `harness.signal(taskId, Approval, key, { allow: true })`. Results are `delivered`, `duplicate`, `invalid`, `closed` (the call ended, was aborted, or the deadline passed first) and `not_found`. Durable says nothing checks who sends a signal, so the host must authenticate senders.
- **Duplicates and expiry are built in.** A second answer for the same key is `duplicate`. An unanswered request ends through the deadline path, and the documented example turns it into `block: "No approval within a day"`. Both match the rules already written in [Notifications and approvals when away](notifications-and-approvals-when-away.md): first answer wins, nothing is approved by waiting.
- **Approvals bind to arguments.** The documented example keys the question on a digest of the call's arguments, so approving one `bash` command does not approve the next. The docs warn that a later hook that rewrites arguments can make a call run with arguments nobody approved, so ordering of hooks matters.
- **Gates re-run on every wake,** including after a restart or when an extension is installed or removed, so they must be idempotent and memoise their deadlines.
- **The spec's own sample is a `Permissions` extension** with a one-line `isDangerous(call)` check. Durable ships the hook point and leaves the policy to the host. The p4 app says the same: "the base has no approvals machinery: the plugin asks people and delivers the answer."
- **Where tools touch the world.** Built-in `read`, `write`, `edit` and `bash` act only through an `ExecutionEnv` the host supplies per conversation. That is the natural seam for putting a sandbox or container under Durable's tools.
- **Label:** Durable is marked experimental, with breaking changes in about half its releases, so pin it. Whether hooks also see calls made from inside a `codemode` script (documented as nested tool calls) is **unverified**, and matters because a script could otherwise sidestep a gate.

### Limits that matter for us

- Gates only see Durable's own tools. A vendor CLI run as a sub-agent makes its own tool calls inside its own process, and Durable sees none of them. Durable can gate "start Claude Code with this task", not what Claude Code then does.
- Pi's `tool_call` event and Durable's `beforeTool` are two separate systems. We build on Durable, so Pi's extension events matter only as a design reference.

## Codex CLI

All verified from source unless marked.

- **Two independent dials.** The sandbox mode is `read-only`, `workspace-write` or `danger-full-access` (and an `external-sandbox` value for use under an outside sandbox). The approval policy is `untrusted`, `on-request`, `granular` or `never`. An older `on-failure` name is an alias of `on-request`.
- **`granular` is the interesting one.** Separate switches allow or auto-reject sandbox escalation, execpolicy `prompt` rules, skill scripts, the `request_permissions` tool and MCP elicitations. A switch set to false rejects that category without asking you.
- **Defaults are unconfirmed.** The code defaults to `read-only` and `on-request`, but the official docs say defaults depend on whether a folder is trusted. Not verified.
- **YOLO:** `--dangerously-bypass-approvals-and-sandbox`, alias `--yolo`. The help says "EXTREMELY DANGEROUS. Intended solely for running in environments that are externally sandboxed." In `codex exec` it also skips the git-repository check. There is also `--approve-for-me` (alias `--not-so-yolo`): approvals go to an automatic reviewer sub-agent under the workspace-write sandbox. The config key is `approvals_reviewer` with values `user` and `auto_review`.
- **Rules:** execpolicy files use `prefix_rule(pattern=[...], decision="allow|prompt|forbidden", justification=..., match=[...], not_match=[...])` in a Starlark syntax. The examples double as load-time tests. Command-prefix matching is probably reusable thinking for us.
- **Config layers:** user and project `config.toml`, a system `/etc/codex/managed_config.toml`, and admin requirements that constrain what lower layers may set (verified in the loader code, details not read).
- **Hooks:** a `PermissionRequest` hook runs before any approval UI and can return allow, deny, or no verdict. Any deny wins, otherwise the last allow wins. A `PreToolUse` hook can block.
- **Headless `codex exec`:** the exec client rejects every approval request it receives (command, file change, user input, MCP elicitation, patch). So a trial of a risky step fails rather than hangs. This matches our earlier test ("rejects, item fails, exit 0").
- **Programmatic approvals:** `codex app-server` sends server requests `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval` and `mcpServer/elicitation/request`. The answer for commands is one of `accept`, `acceptForSession`, `acceptWithExecpolicyAmendment`, `applyNetworkPolicyAmendment`, `decline` or `cancel`. Decline continues the turn; cancel interrupts it. If no capable client is connected when approval is needed, the command is rejected.
- **Trap:** `acceptForSession` and the amendment answers make Codex remember the decision in its own rule store. A host should answer with plain `accept` unless it deliberately wants Codex to learn.

## Claude Code

Verified from the official docs, fetched 2026-12-09. Claude Code 2.1.337 was used in our test.

- **Modes:** `default` (also called manual), `acceptEdits`, `plan`, `auto` (a classifier model reviews actions in the background), `dontAsk` (anything that would prompt is denied) and `bypassPermissions`.
- **YOLO:** `--dangerously-skip-permissions`, equal to `--permission-mode bypassPermissions`. The docs say: "Only use this mode in isolated environments like containers, VMs, or dev containers without internet access." It refuses to start as root. A project's checked-in settings cannot turn it on, and managed settings can forbid it (`permissions.disableBypassPermissionsMode`).
- **What bypass still does not skip:** deny rules hold in every mode, including bypass. Allow rules have no effect in bypass. A short list of actions still prompt (critical-path `rm`, cross-session messaging safeguards, and some others).
- **Rules:** `Tool` or `Tool(specifier)` in `allow`, `ask` and `deny` lists. Evaluation is deny, then ask, then allow, and the first match wins. A broad deny cannot be carved out by a narrow allow. Rules combine across all settings levels, and a deny at any level beats an allow at any other.
- **Settings layers, highest first:** managed settings, command line, project local (`.claude/settings.local.json`), shared project (`.claude/settings.json`), user (`~/.claude/settings.json`). Choosing "don't ask again" writes an allow rule into the project-local file.
- **Hooks:** a `PreToolUse` hook returns `permissionDecision` of `allow`, `deny`, `ask` or `defer`. A hook's `allow` does not beat a deny or ask rule. A hook that exits 2 blocks even when an allow rule matches. A hook that times out does not block, so a stalled hook is not a gate. A `PermissionRequest` hook returns allow or deny.
- **Sandbox:** on Linux it uses `bubblewrap` and `socat`. With `sandbox.autoAllowBashIfSandboxed`, sandboxed shell commands run without a prompt, so the sandbox substitutes for the prompt. The docs say permissions and sandbox are complementary layers.
- **Headless:** since 2.1.302, `claude -p` starts in manual mode, and calls that need approval are denied unless an allow rule, hook, `canUseTool` callback or `--permission-prompt-tool` approves them. `--permission-prompts none` turns waiting into denial for unattended jobs.
- **Programmatic approvals:** the Agent SDK `canUseTool` callback receives the tool name, its input, suggested permission updates and a cancel signal, and returns allow (optionally with changed input) or deny. In the CLI the same exchange is `can_use_tool` over stream-json with `--permission-prompt-tool stdio`, which is not listed in its help (from our earlier test, **unverified in docs**). The callback runs last, after hooks, deny rules, ask rules, the mode and allow rules, so anything allowed earlier never reaches the host.
- **Trap:** answers with "always allow" suggestions write rules into Claude's own settings files. The host should not apply them.

## Gemini CLI

Verified from source and docs.

- **Modes:** `default`, `auto_edit`, `plan` (read-only) and `yolo`, set with `--approval-mode` or `general.defaultApprovalMode`. `--yolo` is deprecated in favour of `--approval-mode=yolo`.
- **YOLO control:** `security.disableYoloMode: true` blocks it "even if enabled by a flag", and the enterprise docs recommend it.
- **Policy engine:** TOML rules with `toolName`, `argsPattern` (RE2 on the call's arguments), `commandPrefix`, `mcpName`, a `decision` of `allow`, `deny` or `ask_user`, a priority from 0 to 999, optional `modes` and an `interactive` flag. The highest priority wins, with tiers Default, Extension, Workspace, User and Admin (admin in `/etc/gemini-cli/policies` must be owned by root).
- **Workspace policies are broken:** the docs say project-level policies currently have no effect (issue 18186). Unverified whether that has changed.
- **Denied tools vanish:** a global `deny` removes the tool from the model's view entirely, which is a nice property to copy.
- **Headless:** `ask_user` is treated as `deny` in non-interactive mode.
- **Sandbox:** optional, via `-s` or `GEMINI_SANDBOX`, with Docker, Podman, gVisor (`runsc`), LXC or macOS Seatbelt. No Landlock or bubblewrap option is documented.
- **Hooks:** `BeforeTool` can return `decision: "deny"` with a reason.
- **Programmatic approvals:** `gemini --acp` speaks the Agent Client Protocol. Permission requests are `session/request_permission`, and the client can change the approval level with `setSessionMode`. In ACP the file system is proxied through the client.

## Antigravity (`agy`)

Everything here comes from the official docs read through a summarising tool, plus our own test. **Partly unverified.**

- **Modes:** `auto` (default where available, needs the terminal sandbox, not offered to business or enterprise accounts), `accept-edits`, `default` and `plan`. A separate `toolPermission` setting has `strict`, `always-proceed`, `proceed-in-sandbox` and `request-review`.
- **YOLO:** `--dangerously-skip-permissions`, equal to `toolPermission: always-proceed`. Per the docs it takes precedence over the mode.
- **Rules:** `permissions.allow`, `ask` and `deny` lists in `~/.gemini/antigravity-cli/settings.json`, written `command(git)`, `command(regex:...)`, `read_file(path)`, `write_file(path)`, `read_url(domain)`, `execute_url(domain)`, `mcp(server/tool)`. Docs state the precedence as deny, then ask, then allow. Granted file paths also feed the sandbox's allowlists.
- **Sandbox:** off by default in the CLI. `enableTerminalSandbox` or `--sandbox` turns it on, and `auto` mode turns it on by itself.
- **Hooks:** JSON hooks can intercept before tool calls. How they relate to permission prompts is not documented.
- **Headless `-p`:** the docs say no prompt is possible, so tools are "handled by policy", unapproved calls are soft-denied with exit code 0 and a notice on stderr, and with no mode set `-p` runs in `auto` where available. A run can end `WAITING` in JSON output (meaning not documented).
- **ACP:** `agy acp` starts a JSON-RPC server over stdin and stdout. Our test saw `session/request_permission`, and `session/cancel` to stop. The docs page names neither, and describes nothing about modes, options or client-side control.
- **Contradiction with our test:** the docs say `auto` mode still pauses for writes outside the workspace and risky actions. In our test, `agy -p` overwrote a file outside its working folder without asking, with local settings that allowed access outside the workspace. Either `auto` was not active, the settings overrode it, or the docs overstate. Not resolved. Until it is, assume Antigravity's own checks can be bypassed by its own settings and rely on an external sandbox.
- **Also unverified:** whether `--mode` is accepted in headless runs (the docs flag table omits it), and what Linux sandbox technology `agy` uses.

## Comparison

| Topic                      | Pi (with Durable)                   | Codex                                            | Claude Code                                        | Gemini CLI                                       | Antigravity (unverified)                     |
| -------------------------- | ----------------------------------- | ------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| Ask for everything         | Not built in; write a gate          | `untrusted`, or `on-request` with `read-only`    | `default` (manual)                                 | `default`                                        | `default` with `request-review`, or `strict` |
| Auto-edit in workspace     | Not built in                        | `workspace-write` with `on-request`              | `acceptEdits`                                      | `auto_edit`                                      | `accept-edits`                               |
| Read-only exploration      | `--tools read,grep,find,ls`         | `read-only`                                      | `plan`, or `dontAsk` with read rules               | `plan`                                           | `plan` (read-only not confirmed)             |
| Model-judged autonomy      | None                                | `--approve-for-me` (auto reviewer)               | `auto` (classifier)                                | None found                                       | `auto`                                       |
| Never ask, deny the rest   | `block` in a gate                   | `never`                                          | `dontAsk`                                          | `ask_user` is denied when headless               | soft-deny in `-p`                            |
| Skip everything ("YOLO")   | The default                         | `--yolo`                                         | `bypassPermissions`                                | `yolo`                                           | `--dangerously-skip-permissions`             |
| Can an admin forbid YOLO   | Not applicable                      | Admin requirements (details unread)              | `disableBypassPermissionsMode` in managed settings | `security.disableYoloMode`                       | Not documented                               |
| Rule order                 | Your code                           | Prefix rules: allow, prompt, forbidden           | Deny, then ask, then allow                         | Highest priority wins; admin above user          | Deny, then ask, then allow                   |
| Where rules live           | Your extension                      | `config.toml`, `.rules`, `/etc/codex`            | Five settings levels; managed wins                 | `~/.gemini/policies`, `/etc/gemini-cli/policies` | `~/.gemini/antigravity-cli/settings.json`    |
| Built-in sandbox           | None; container, VM or Gondolin     | Landlock or seccomp on Linux (not read in depth) | `bubblewrap` plus `socat`                          | Docker, Podman, gVisor, LXC, Seatbelt            | Terminal sandbox, off by default in the CLI  |
| Hook that gates a call     | `beforeTool` in Durable             | `PreToolUse`, `PermissionRequest`                | `PreToolUse`, `PermissionRequest`                  | `BeforeTool`                                     | JSON hooks, semantics undocumented           |
| Headless, nobody to answer | Hangs until a signal or deadline    | Rejects the request                              | Denies the call                                    | Denies                                           | Soft-deny, exit 0 (but see our test)         |
| Two-way host channel       | `harness.signal()` with the task id | `codex app-server` requests                      | `canUseTool`, or `can_use_tool` over stream-json   | `--acp`, `session/request_permission`            | `agy acp`, `session/request_permission`      |
| Host can change mode live  | Install or remove extensions        | Per turn or thread settings (unverified)         | Mode switch per session (SDK)                      | ACP `setSessionMode`                             | Unknown                                      |
| Remembers "always allow"   | Never, unless we build it           | Into execpolicy, with `accept*` answers          | Into `settings.local.json`                         | Persistent approvals (setting-gated)             | Rules in settings (unverified for prompts)   |

## What Pi and Durable already give us

- A gate that stops one call, waits for a person with no cost, and survives restarts.
- An answer channel with idempotent delivery, deadlines and a final `closed` result.
- Approval keyed to arguments, which stops one yes from covering many commands.
- A seam (`ExecutionEnv`) for putting a sandbox under Pi-native tools.
- A durable record: the call, the park and the answer all land in the stored conversation, which is most of an audit trail.

## What we have to build

1. **The rule engine.** Allow, ask and deny rules over actions (read a path, write a path, run a command, reach a host, use a tool). All four vendors converge on deny, then ask, then allow, so copy that. Add tiers where an admin or owner layer beats a project layer, and a project can only tighten. Claude Code's refusal to let a checked-in settings file enable bypass, and Gemini's disabled workspace tier, point at the same rule.
2. **Permission levels** that the owner picks and the rule engine uses (a draft is below).
3. **The approval list and its screen,** feeding Durable signals, with notifications as already sketched.
4. **One adapter per vendor** that turns each channel's request into a common action, asks the rule engine, and answers in the vendor's own format. Plain accept or decline only, so vendors never persist their own rules.
5. **The sandbox launcher,** per [Sandboxing and permissions](sandboxing-and-permissions.md): start each agent with an enforced profile whose strength matches its level. The vendor's own sandbox is a second layer, not the first.
6. **Level enforcement outside the agent.** The level of a run is set by the host at launch and changed only by the owner (or a controller that merely proposes). An agent can ask for more, never grant itself more.
7. **Audit.** Record every request, decision, who decided (rule, owner, timeout) and the rule that matched.

## Mapping vendor modes onto our levels

A draft ladder, to react to. Names are placeholders.

| Level                | Meaning                                                                 | Pi / Durable                                | Codex                               | Claude Code                                       | Gemini                     | Antigravity                            |
| -------------------- | ----------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------- | ------------------------------------------------- | -------------------------- | -------------------------------------- |
| 0 Look               | Read inside the workspace only                                          | Read tools only, gate blocks the rest       | `read-only` plus `never`            | `plan`, or `dontAsk` plus read allow rules        | `plan`                     | `strict`, deny rules for writes        |
| 1 Ask                | Ask for anything that changes something                                 | Gate asks for write, edit, bash             | `on-request` plus `workspace-write` | `default`, answered by `canUseTool`               | `default`                  | `default` or `request-review` over ACP |
| 2 Work in the folder | Edit and run sandboxed commands in the workspace, ask for the rest      | Gate allows workspace paths, asks otherwise | `workspace-write` plus `on-request` | `acceptEdits` plus the sandbox auto-allowing Bash | `auto_edit` plus sandbox   | `accept-edits` plus `--sandbox`        |
| 3 Unattended         | No prompts, only inside a verified external sandbox with a narrow grant | Default behaviour, inside the sandbox       | `never`, inside the sandbox         | `bypassPermissions`, inside the sandbox           | `yolo`, inside the sandbox | `always-proceed`, inside the sandbox   |

Rules for the ladder, suggested:

- **Level 3 requires a sandbox the host launched and checked.** Without it, the host refuses and offers level 2.
- **Levels 0 to 2 use vendor modes only as a second layer.** The host answers requests itself, so a vendor mode never grants more than the host's rules.
- **At level 3, pass deny rules anyway** (Claude Code honours them even in bypass, and Gemini and Antigravity have deny rules), for credentials, the Workstation data folder and other agents' login files.
- **Never pass a vendor's skip-everything flag because an agent, a file or a project setting asked for it.** Only the owner's explicit level choice does, per run.
- **Default to level 1 or 2 and make 3 an explicit, per-run choice,** shown clearly in the interface.

## Risks

- **YOLO plus sub-agents is the main one.** The orchestrator on Pi runs with no checks unless we add them. If a vendor CLI is started through Pi's `bash` tool instead of our adapter tool, the vendor's flags are whatever the model typed, including `--yolo`. Keep launching vendor CLIs to the adapter tool only, and gate `bash` in Durable to refuse vendor CLI names and shell-outs that contain them. A determined model can still get around that, so the sandbox must hold even if the gate does not.
- **Confused deputy.** A level 0 agent asks the unrestricted orchestrator to do the thing for it. Every agent's requests, including the orchestrator's own `bash`, go through the same rule engine, and the orchestrator is not exempt.
- **Vendors persist their own rules.** Claude Code writes allow rules to `settings.local.json`, Codex can add execpolicy amendments, and Gemini can store permanent approvals. These drift away from our rules and outlive the run. Answer with one-time accepts, and treat a vendor's "always" suggestion as a proposal for our own rule list.
- **Headless runs deny or hang, not ask.** Codex and Claude Code deny, Gemini denies, Antigravity soft-denies with exit 0, and Durable waits. A task that "succeeds" may have skipped the step it was denied. The adapter must read the denial lists and mark the run accordingly, which also matches the earlier finding that an exit code alone says nothing.
- **Antigravity may act without asking** despite its docs. It stays out of real work until sandboxed and verified.
- **Prompt injection is out of scope for every vendor and for Pi.** Instructions in `AGENTS.md`, `CLAUDE.md`, comments or fetched pages can steer any agent. Rules reduce harm but do not stop an injected agent from using what it is allowed to use. Network and credentials need their own limits.
- **The floor is only as good as the sandbox.** nono's built-in Claude and Codex profiles allow all network, it is before 1.0, and it targets careless agents, not hostile ones.
- **Things move fast.** Claude Code and Codex both changed headless defaults recently, Gemini has a known broken tier, Durable is experimental and Antigravity's docs have gaps. Pin versions and re-check this page when upgrading.
- **Hooks as gates have sharp edges.** In Claude Code a timed-out hook does not block, and in Durable a gate re-runs on every wake. Prefer rules and sandbox for hard limits, and use hooks for judgement calls.

## Questions for Rajesh

1. Is the four-level ladder the right shape, or do you want fewer levels (for example ask, work, unattended)?
2. Should level 3 ever be allowed without a verified sandbox, even for a single run you choose yourself?
3. Should "always allow" answers from you become Workstation rules (stored in our own folder, shown and editable), instead of being left to each vendor?
4. Do we wait for a prototype to settle the unverified items (Antigravity's real behaviour under `-p` and ACP, whether Durable gates see codemode calls), or do you want those checked first?
