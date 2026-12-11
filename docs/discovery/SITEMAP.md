# Discovery index

Catalog of the concepts and ideas we discuss before design. Each concept gets one Markdown file in this folder, edited in place when the discussion resumes. Add a link and a short summary here when you add one.

"Now" means it matters for the first desktop client. "Later" means kept possible, not a priority.

| Concept                                                                           | When                       | Description                                                                                                  |
| --------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [Overview](overview.md)                                                           | Now                        | What Workstation is, why, and where we are                                                                   |
| [Projects and sessions](projects-and-sessions.md)                                 | Now                        | Projects, their conversations, hand-offs to other CLI agents, and studios                                    |
| [Studio events and conversations](studio-events-and-conversations.md)             | Now                        | How studio feedback wakes an agent, and when a new conversation starts                                       |
| [Studio life cycle and sleep](studio-life-cycle-and-sleep.md)                     | Now                        | When a studio is active, idle or asleep, and what wakes it                                                   |
| [Video studio data and cleanup](project-data-and-cleanup.md)                      | Now                        | What the video studio keeps, and what its cleanup removes                                                    |
| [Vendor CLI sub-agents](vendor-cli-subagents.md)                                  | Now                        | Running Claude Code, Codex and Antigravity under our orchestrator, with test results                         |
| [Sandboxing and permissions](sandboxing-and-permissions.md)                       | Now, paused                | Limiting what agents can touch, and what we found about nono                                                 |
| [Permission models research](permission-models-research.md)                       | Now                        | How each agent decides what needs asking, and a draft level mapping                                          |
| [Approvals only when it matters](approvals-when-it-matters.md)                    | Now                        | What Pi Durable's park-and-resume approval shows in the videos, and what Workstation needs on top            |
| [Asking a human with Durable](approvals-durable-mechanism.md)                     | Now                        | How decline, discuss and ask again work on Durable's gate and signals, and what we must build                |
| [Projects, sections and the coordinator](projects-sections-and-coordinator.md)    | Now                        | Options for one Durable store, sections with their own memory, and a coordinator that can change Workstation |
| [Memory and agent handoff](memory-and-agent-handoff.md)                           | Now                        | Context kept outside agents, and moving a task to another one                                                |
| [Claude Code memory research](memory-research-claude-code.md)                     | Now                        | How Claude Code stores memory, the Simon Scrapes approach, and what to borrow                                |
| [How Pi handles memory](memory-research-pi.md)                                    | Now                        | What Pi and Pi Durable offer for memory, what is missing, and ideas for the memory layer                     |
| [Project knowledge and the Elephant Goldfish model](project-knowledge-egm.md)     | Now                        | What stays in project docs, code or hooks, and what is personal memory                                       |
| [Memory approach](memory-approach.md)                                             | Now                        | Why not a maintained memory, the two options, and the search-over-conversations leaning                      |
| [Runtime and background service](runtime-and-service.md)                          | Now                        | Where the runtime lives, and working with the window closed                                                  |
| [Service architecture](service-architecture.md)                                   | Now                        | One service, studio parts, supervisor, local socket, and ask_human: the owner's decisions                    |
| [Repo tree and the name Core](repo-tree-and-core.md)                              | Now                        | Repo tree, created for JavaScript, and Core as the name of the background service                            |
| [First slice: Core, its protocol and the chat page](first-slice-protocol.md)      | Now                        | What the first slice built: data folder, lock, sign-in, endpoints, SSE events, paging and crash recovery     |
| [Commands, preferences and logging](commands-and-preferences.md)                  | Now                        | The command registry, key bindings, slash commands, Preferences in Core, Core's log, the shell and themes    |
| [Tooling map](tooling-map.md)                                                     | Now                        | Tools needed per purpose before setup, with a day-one set and what to add later                              |
| [Where the service keeps its data](storage-locations.md)                          | Now                        | `~/.workstation` as the home folder, and how other tools do it                                               |
| [Connections and multiple devices](connection-and-multi-device.md)                | Local link now, rest later | How clients reach the service, and keeping other devices possible                                            |
| [Notifications and approvals when away](notifications-and-approvals-when-away.md) | Desktop now, rest later    | What waits for your answer, and how you are told                                                             |
| [What is a studio?](what-is-a-studio.md)                                          | Now                        | What a studio is for, its technology, and a draft shape                                                      |
