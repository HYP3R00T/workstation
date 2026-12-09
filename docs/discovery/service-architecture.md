# Service architecture

How Workstation is split into processes, and how they reach each other. Decisions by the owner are marked **Decided**. Everything under **Suggested** or **Open** is not agreed.

## One service owns the agents

**Decided by the owner (2026-12-09):**

- One local background service owns all agents and all conversations. It is Option B in [Runtime and background service](runtime-and-service.md).
- The desktop app (Tauri, Rust) is only a client. It holds no agent state, so the shell can be swapped, and terminal or mobile clients can be added later. They are not planned now.
- Pi is JavaScript, so the service is a separate process from the Rust app.

## Studios

**Decided by the owner (2026-12-09):**

- A studio is an installable package with up to three parts:
    - a server part: its tools, agent instructions and data;
    - optional worker processes for heavy jobs;
    - a web UI bundle that the app loads in a panel. The bundle talks only to the service, never to a worker or the network directly.
- Studios and the bridge run as separate processes from each other.
- Light parts of a studio may run in-process. Heavy jobs run as workers.

What a studio is for is in [What is a studio?](what-is-a-studio.md).

## Supervisor

**Decided by the owner (2026-12-09):**

- A plain supervisor restarts crashed processes. It restarts only the active ones, and backs off between attempts.
- The agent is called only after repeated crashes. It must first ask the owner through `ask_human` before it investigates or fixes anything.
- This can come later. It is not to be over-designed now.

## Socket

**Decided by the owner (2026-12-09):**

- The app connects to the service over a local socket file inside `~/.workstation`.
- Access is protected by file permissions. No TCP port is opened by default.
- This replaces the loopback-first suggestion in [Connections and multiple devices](connection-and-multi-device.md). Remote and phone access stay a later question, and the exact socket path inside the folder is not fixed. The folder itself is in [Where the service keeps its data](storage-locations.md).

## Approvals

**Decided by the owner (2026-12-09):**

- There is no operational permission mechanism, like Pi. Agents get access.
- The human is asked only when the agent calls the `ask_human` tool. The design is in [Asking a human with Durable](approvals-durable-mechanism.md).

## Open

- Exactly how a studio's web UI bundle is loaded into the app panel.
- The card layout for `ask_human`, deferred.
- Which studio parts count as light enough to run in-process.
- How the socket reaches the web UI panel, given that the web page inside Tauri cannot open a Unix socket itself and Rust would relay (see [Connections and multiple devices](connection-and-multi-device.md)).
