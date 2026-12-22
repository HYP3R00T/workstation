# First slice: Core, its protocol and the chat page

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

What was built on 2026-12-10 as the first working slice, and how it behaves. The slice was agreed with the owner before it was built: Core runs one Pi Durable conversation behind a loopback web address, and the web app is one chat page. The model is a stub for now. Anything marked **Open** is not decided.

## Running it

- `mise run server` starts Core (port 7431) and the web dev server (port 5173), both on 127.0.0.1. Core prints a one-time login link that points at the web dev server. Open it within five minutes.
- `mise run start` builds the web app, then runs Core alone, serving the built app at <http://127.0.0.1:7431>.
- `mise run login` prints a fresh login link for the running Core.
- `WORKSTATION_HOME`, `WORKSTATION_CORE_PORT`, `WORKSTATION_WEB_PORT` and `WORKSTATION_STUB_TPS` (the stub model's tokens per second) override the defaults, for example to run a second copy beside the first.

## Versions

Core pins `@earendil-works/pi-durable`, `pi-ai`, `pi-schema` and `chord` to one exact version (1.8.0 then, 1.11.0 since 2026-12-22), because Durable is experimental and breaks often. 1.9.0 was out but younger than pnpm's minimum release age, and the cooldown was kept rather than bypassed. The `protobufjs` install script that pi-ai pulls in is denied in `pnpm-workspace.yaml` (`allowBuilds`); everything works without it.

Durable cannot open storage that a newer Durable wrote. Core then stops at start with a message naming the file and what to do (upgrade, or move the file and its `-wal` and `-shm` files aside), instead of a stack trace. This happened once on 2026-12-10: an empty database written by 1.9.0 was moved to `~/.workstation/core/backup-durable-1.9.0-20261210-141911/`.

## Data and the lock

Everything is owner-only: folders 0700, files 0600 (Core sets its umask to 077).

```text
~/.workstation/
  core.json        discovery file: pid, address, start time, protocol version; removed on a clean stop
  core/
    core.lock      held while a Core runs
    durable.sqlite Pi Durable's storage (SQLite, WAL)
    token          the owner token
    sessions.json  hashes of signed-in browser sessions
    credentials.json model-provider keys and sign-in tokens (see Model providers)
    device-id      a stable ID for this install, made the first time a provider sign-in asks for one
```

Durable allows one writer per storage and does no locking across processes. `core.lock` is an SQLite database held in exclusive locking mode, which takes an operating-system file lock. The kernel drops it when the process dies, also on `kill -9`, so a crash never leaves a stale lock and a reused process ID cannot fool it. A second Core on the same folder exits with code 1.

## Sign-in

- The owner token is random and lives in `core/token`. A program that can read it proves it is the owner by sending it as a bearer token to `POST /api/login-links`, which returns a login link. `mise run login` does this. The token is never a cookie.
- A login link carries a one-time code, valid for five minutes. `GET /login?code=…` spends it and gives that browser its own session: an `HttpOnly`, `SameSite=Strict` cookie valid for 30 days. Core stores only a SHA-256 hash of each session, so sessions survive a Core restart.
- A login link that fails redirects to `/?login=<reason>`, where the reason is `invalid` (never issued), `expired` (older than five minutes), `used` (already spent) or `rate_limited`. The signed-out page shows a plain message for each, and has a field that takes a pasted link or code.
- Each session records the browser it signed in from (its user agent), when it signed in, when it was last seen and when it expires. The Account panel lists them, marks "This browser", and can revoke any of them. Revoking a session also closes its open event stream at once, so that browser drops to the signed-out page. Signing out revokes the current session and clears the cookie.
- Sign-in attempts (login links and wrong bearer tokens) are limited to 10 a minute.
- Core listens on 127.0.0.1 only, answers only requests whose `Host` is one of its own origins (against DNS rebinding), and refuses a browser `POST` whose `Origin` is another site. Responses carry `Referrer-Policy: no-referrer`, so a login code never leaks in a referrer, and a strict content security policy.

## Endpoints

All but the first two need the session cookie.

| Method and path                                                     | What it does                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/login-links`                                             | With the owner token: a new login link                                                                                                                                                                                                                    |
| `GET /login?code=`                                                  | Spends a login code, sets the session cookie, redirects to `/`                                                                                                                                                                                            |
| `GET /api/session`                                                  | 200 when signed in, else 401; the page uses it to tell "signed out" from "Core down"                                                                                                                                                                      |
| `GET /api/sessions`                                                 | All signed-in sessions, newest first, with `current` on this browser's own                                                                                                                                                                                |
| `DELETE /api/sessions/:id`                                          | Revokes a session and closes its event streams                                                                                                                                                                                                            |
| `POST /api/logout`                                                  | Revokes this browser's session and clears its cookie                                                                                                                                                                                                      |
| `GET /api/events`                                                   | The one SSE stream per client, described below; `?conversation=<id>` picks the conversation, `none` (or a gone one) none, the coordinator without it                                                                                                      |
| `GET /api/workspace`                                                | Projects, sections and conversations; also sent as the `workspace` event whenever they change                                                                                                                                                             |
| `PATCH /api/coordinator`                                            | Changes the coordinator's `{ name?, icon?, color?, tone?, instructions? }`; its title follows the name                                                                                                                                                    |
| `POST /api/coordinator/clear`                                       | Starts the coordinator over: a new empty conversation takes its place                                                                                                                                                                                     |
| `GET /api/folders`                                                  | The folders inside `?path=` (default: home) on Core's computer, for the folder picker; `files=1` adds its files, `hidden=1` the hidden ones                                                                                                               |
| `GET /api/picker`                                                   | `{ available }`: whether Core can open the computer's own file picker (it needs a desktop: zenity or kdialog on Linux, AppleScript on macOS)                                                                                                              |
| `POST /api/picker`                                                  | `{ kind: "folder" \| "files", start? }`: opens that picker on Core's computer and answers `{ paths }`, empty on Cancel; 501 without a desktop, 409 while one is open                                                                                      |
| `POST /api/projects`                                                | Makes a project `{ name, folders, icon?, color? }` with a "General" section; every folder must exist                                                                                                                                                      |
| `PATCH /api/projects/:id`                                           | Changes its name, folders, icon, colour, instructions or check command, and its own run choices: the model and thinking level new conversations start with, summarizing, compaction thresholds and the review hook (`null` goes back to the machine's)    |
| `DELETE /api/projects/:id`                                          | Removes it with its sections and conversations; the folders are left alone                                                                                                                                                                                |
| `POST /api/projects/:id/sections`                                   | Adds a section `{ name }`                                                                                                                                                                                                                                 |
| `PATCH /api/sections/:id`                                           | Renames it, or changes its instructions                                                                                                                                                                                                                   |
| `DELETE /api/sections/:id`                                          | Removes it with its conversations; a project keeps at least one                                                                                                                                                                                           |
| `POST /api/conversations`                                           | Makes a conversation `{ sectionId?, title?, message? }`, outside every project without a section, sending `message` first (it may carry images, like a send); untitled ones take their first message's words, or the title model's title                  |
| `PATCH /api/conversations/:id`                                      | Renames it, or moves it to another section (`sectionId: null` takes it out of every project)                                                                                                                                                              |
| `DELETE /api/conversations/:id`                                     | Stops and removes it; streams watching it end after the `workspace` event                                                                                                                                                                                 |
| `GET /api/conversations/:id/messages`                               | A page of the transcript: `?before=<entry number>&limit=<1..100, default 30>`                                                                                                                                                                             |
| `GET /api/conversations/:id/messages/:item`                         | One item with its long texts whole                                                                                                                                                                                                                        |
| `POST /api/conversations/:id/messages`                              | Sends `{ clientId, text, mode?, images? }` (text may be empty with images; up to 64 MB) (`steer` joins the work under way); answers `{ submissionId, status }`                                                                                            |
| `POST /api/conversations/:id/stop`                                  | Stops the answer being written and drops queued messages (Durable's `abort`)                                                                                                                                                                              |
| `POST /api/conversations/:id/continue`                              | Answers again from the context as it is, after a stopped or failed answer; 409 while busy                                                                                                                                                                 |
| `POST /api/conversations/:id/compact`                               | Summarizes older messages now, `{ instructions? }`; answers `{ compacted }`, false when there was too little                                                                                                                                              |
| `POST /api/conversations/:id/reset`                                 | Starts a new context `{ handoff? }`; the messages stay in the transcript                                                                                                                                                                                  |
| `POST /api/conversations/:id/fork`                                  | `{ at, message? }`: a new conversation with the messages up to `at`; with `message`, edits user message `at`                                                                                                                                              |
| `DELETE /api/conversations/:id/queued/:n`                           | Withdraws a queued message before it is placed; 409 once placed                                                                                                                                                                                           |
| `POST /api/conversations/:id/answer`                                | `{ callId, answer }`: the owner's reply to a question in `live.asks` (answered with a value, declined, or discuss, each with an optional note); 404 when nothing waits, 400 when it does not fit                                                          |
| `PUT /api/conversations/:id/run`                                    | `{ maxTurns?, autoCompaction?, compaction? }`: its own turn limit (0 for none), automatic summaries and summary thresholds (`reserveTokens`, `keepRecentTokens`, `backgroundTokens`, each `null` alone to follow Preferences); `null` follows Preferences |
| `GET /api/conversations/:id/agents`                                 | Its subagents and background agents, newest first: `{ agents: [{ id, taskId, task, running, background }] }`                                                                                                                                              |
| `GET /api/agents/:id/messages`                                      | A subagent's transcript, read-only, paged like a conversation's (`before`, `limit` up to 100); 404 for anything but a subagent                                                                                                                            |
| `POST /api/tasks/:id/stop`                                          | Stops a live task from `workspace.tasks` and the work it owns, such as a subagent; 404 when it is not live                                                                                                                                                |
| `GET /api/conversations/:id/messages/:itemId/images/:n`             | Image `n` of a user message, as stored after fitting                                                                                                                                                                                                      |
| `DELETE /api/reports`                                               | Clears Durable's reports from `workspace.reports`                                                                                                                                                                                                         |
| `GET /api/usage`                                                    | Tokens and cost of every conversation in the store, per model and tool                                                                                                                                                                                    |
| `PUT /api/thinking`                                                 | Sets the thinking level new conversations start with, one the default model supports                                                                                                                                                                      |
| `PUT /api/conversations/:id/model`                                  | Sets one conversation's own model, `{ provider, modelId }`, keeping its thinking level one the model supports; no other conversation changes                                                                                                              |
| `PUT /api/conversations/:id/thinking`                               | Sets one conversation's own thinking level, one of its `thinkingLevels`                                                                                                                                                                                   |
| `GET /api/conversations/:id/setup`                                  | One conversation's setup: its tools with their switches, its folder, how full its context is, and its instructions                                                                                                                                        |
| `PUT /api/conversations/:id/tools`                                  | Switches tools on or off for one conversation: `{ tools: { name: true \| false \| null } }`, where `null` follows its project again                                                                                                                       |
| `PUT /api/projects/:id/tools`                                       | The same for every conversation in a project                                                                                                                                                                                                              |
| `GET /api/tools`                                                    | Every tool group, with the switches for conversations outside projects                                                                                                                                                                                    |
| `PUT /api/tools`                                                    | Switches tools for every conversation, under project and conversation switches                                                                                                                                                                            |
| `PUT /api/tools/descriptions`                                       | Replaces what the model is told a tool does, for every conversation; `null` goes back to the tool's own                                                                                                                                                   |
| `PUT /api/tools/rules`                                              | `{ rules: { name: { replay?, executionMode?, maxBytes?, maxLines?, retain?, deferred? } \| null } }`: how a tool runs, for every conversation; `null` goes back to the tool's own (`GET /api/tools` shows both)                                           |
| `GET /api/tools/source?name=`                                       | The file a tool's code is in, read-only, for Preferences › Advanced › Tools                                                                                                                                                                               |
| `GET /api/skills`                                                   | Every skill found, with its switch for new conversations, and the folders looked in; `?project=` adds that project's folders and switches                                                                                                                 |
| `PUT /api/skills`                                                   | Switches skills for new conversations: `{ skills: { name: true \| false \| null } }`                                                                                                                                                                      |
| `PUT /api/projects/:id/skills`, `PUT /api/conversations/:id/skills` | The same for a project, or one conversation (answers with its setup)                                                                                                                                                                                      |
| `PUT /api/skills/roots`                                             | `{ roots?: { path: on }, add?, remove? }`: switches a listed folder on or off (a vendor folder is used only while on, any other is hidden while off), adds an existing folder by full path as a custom root, or forgets a custom root                     |
| `POST /api/skills/refresh`                                          | Looks at the skill folders again                                                                                                                                                                                                                          |
| `GET /api/skills/file?path=`                                        | A found skill's `SKILL.md`, its whole description, its folder and every file in it, read-only; any other path is refused                                                                                                                                  |
| `GET /api/skills/file?path=&file=`                                  | One file of that skill: text, an image as a data URL, or only its size when binary or too large; a path that leaves the skill's folder is refused                                                                                                         |
| `POST /api/skills/open`                                             | `{ path, file? }`: shows the skill's folder, or that file, in the computer's file manager; only for skills Core found; 501 without a desktop                                                                                                              |
| `PUT /api/instructions`                                             | The owner's instructions for every conversation, the coordinator's too: `{ instructions }`, where empty removes them. A conversation's own are set with `PATCH /api/conversations/:id`                                                                    |
| `GET /api/prompts`                                                  | Workstation's named texts with the owner's replacements, `changed` and `defaultChanged`, plus the Workstation and everyone layers                                                                                                                         |
| `PUT /api/prompts`                                                  | Replaces named texts: `{ prompts: { id: text \| null } }`, `null` resets; an unknown id is refused                                                                                                                                                        |
| `GET /api/conversations/:id/prompt`                                 | The system prompt the conversation was last sent, by section, with its tools                                                                                                                                                                              |
| anything else                                                       | The built web app, when Core serves it (`mise run start`)                                                                                                                                                                                                 |

The message shapes are Zod schemas in `packages/protocol` (`@workstation/protocol`). Core validates what it receives with them. The web app imports only their types, so Zod is not in its bundle. The protocol moved there from `apps/core/src/protocol` because the web app is the second program that needs it, as the [repo tree](repo-tree-and-core.md) rule says.

## Items and paging

Each Durable entry maps to one item, numbered by its entry ID, which only grows. System prompt entries are left out. An item is a user message, an assistant answer (text, thinking and tool calls), a tool result, or a note (a reset or a compaction).

- A page holds up to `limit` items, oldest first, and `before`, the cursor for the next older page. `before` is absent at the start of the conversation. The page opens with the newest 30 items and loads older ones as the user scrolls up.
- Long texts come cut: a tool output keeps its first 2,000 characters, an answer its first 20,000, with `truncated` and the full `length`. `GET /api/conversations/:id/messages/:item` returns the whole item.
- A message sent from the page is placed as a `workstation.user` entry whose data keeps the client ID, so the page can match its pending copy.

## Live events

Durable replays nothing: a watch gives the current view, then changes. Core holds one `conversation.watch` and turns each change into events for every open stream. Events, by SSE event name:

- `snapshot`, always first on every connect and reconnect: the newest page, the live state, and the partial answer so far.
- `items`: entries committed since. A client keys items by number, so one it already has is harmless.
- `live`: what is happening now: busy or idle, the model attempt and any retry backoff, running tools with the tail of their output, queued messages, and why the last run failed.
- `text`: the partial answer, as `{ generation, offset, text }`. `text` goes at `offset` of that attempt's text; offset 0 replaces it. A client whose text length does not match `offset` reconnects for a fresh snapshot.
- `ping`, every 10 seconds. A page that hears nothing for 25 seconds treats the stream as dead and reconnects.

Durable commits the partial answer at most every 100 ms, so that is the stream's granularity. A client more than 4 MB behind is cut off and reconnects.

## Sends and crashes

- The client ID is a UUID the page makes, and Core passes it to Durable as the submission's `requestId`. A retried send with the same ID returns the first submission and never runs twice.
- The page keeps a message in local storage until Core admits it, and sends it again after each reconnect.
- After `kill -9`, the next Core reopens the storage and calls `resume()`. The answer the crash cut off stays as an entry with stop reason `aborted`, shown as "cut off", and Durable asks the model again after its retry backoff (2 seconds by default). At most about one second of a partial answer is lost, Durable's documented window.
- A message sent while a run is busy is queued as a follow-up and shown as queued.

## Model providers

Core builds on Pi's own provider layer: `builtinModels()` from `@earendil-works/pi-ai/providers/all` lists every provider Pi ships, each with its own sign-in methods and model list, and `Models.login()` runs a provider's own sign-in. Core adds no code per provider, so a provider Pi adds appears in the web app's Models panel by itself. The code is in `apps/core/src/providers/`; the web side is `apps/web/src/features/models/`.

- Credentials. Core implements Pi's `CredentialStore` over `core/credentials.json` (0600, written atomically, one change at a time). API keys and sign-in tokens are kept only there. The web app learns only whether a provider is connected and by which method; no key, token or code is ever in a response, an event or a log line.
- Nothing ambient. Core gives Pi an auth context that sees no environment variables and no files, so a key in the shell (such as `OPENAI_API_KEY`) or another tool's login file is never picked up. Amazon Bedrock and Google Vertex are left out, because their auth comes only from AWS profiles and gcloud files.
- Sign-ins. One runs at a time, inside Core. Pi's questions and notices become `LoginState`: a sign-in page to open (`authUrl`), a device code to type (`deviceCode`), progress lines, and a question (`prompt`: text, secret, select, or a code to paste). The state goes out on the event stream as the `providers` event; the answer comes back by `POST`. A secret is typed into a password field and passed straight to Pi. A failed sign-in's error is shown with anything token-shaped hidden.
- Model choice. The model is the conversation's own setting in Durable (`configure({ model })`), so it survives restarts. Only a connected provider's models (or the stub) can be chosen. Disconnecting the provider in use goes back to the stub.
- Nothing is sent to a provider until its sign-in is started, or its model is chosen and a message sent.

| Method and path                        | What it does                                                            |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `GET /api/providers`                   | Providers, the model in use and the sign-in in progress                 |
| `GET /api/providers/:id/models`        | A provider's models                                                     |
| `POST /api/providers/:id/login`        | Starts a sign-in: `{ method: "oauth" \| "api_key" }`                    |
| `DELETE /api/providers/:id/credential` | Disconnects a provider (forgets its credential)                         |
| `PUT /api/model`                       | Chooses the model new conversations start with: `{ provider, modelId }` |
| `POST /api/logins/:id/answer`          | Answers the sign-in's question: `{ promptId, value }`                   |
| `POST /api/logins/:id/cancel`          | Cancels the sign-in                                                     |
| `DELETE /api/logins/:id`               | Clears a finished sign-in from the state                                |

The tests use a fake provider (`createFakeProvider` in `apps/core/src/testing/fake-provider.ts`) that signs in like a real one, all inside the process.

## The echo model and the scripted stub

Core starts with the **echo model** (`apps/core/src/providers/echo.ts`), which prints back what was typed. It is the default while no real provider is connected; once one is, Core leaves it out of the provider list and the model picker, and it returns when the last real provider is disconnected. A model that no longer exists (such as a conversation saved with `stub/stub-1`) is replaced by the default.

The scripted stub below is now opt-in: start Core with `WORKSTATION_SCRIPTED=1` (tests pass `scripted: true`).

A scripted model in `apps/core/src/providers/stub.ts` built on pi-ai's faux provider, so everything runs with no login. It answers the same way every time from the last user message: "tool" makes it call `stub_report`, a tool that prints 400 numbered lines slowly; "short" gets one line; "system prompt" gets back the instructions the model was given, so they can be checked; anything else gets a long answer of 12 paragraphs, streamed at 60 tokens a second by default.

## Tests

`mise run test` runs them with Node's test runner. `apps/core/src/core.test.ts` covers owner-only files, the lock, refusing other hosts and sites, single-use login links and their failure reasons, listing and revoking sessions, sign-out, idempotent sends, paging with no gaps or repeats, the snapshot for a client that joins mid-answer, and tool output previews. `apps/core/src/providers/host.test.ts` covers the provider list, ignoring keys in the environment, a sign-in with a page and a pasted code, an API key that is never shown back, choosing a model and getting its answer, disconnecting, and cancelling. `apps/core/src/recovery.test.ts` starts Core as a child process, kills it with `SIGKILL` mid-answer, starts it again, and checks that the answer is written in full, the retried send ran once, the browser session still works, and a second Core is refused. Vitest was not needed.

## Open

- No real provider has been signed in to yet. The stub stays the model until the owner connects one from the Models panel.
- Per-provider "enabled" and per-model "favorite" flags (as Console had), model catalogs refreshed from the network, and thinking level are not in this slice.
- The web dev server and Core in development: `node --watch` restarts Core on file changes but waits for a change after a crash, so recovery in development needs a file save or a restart.
- The decided Unix socket, remote access, several conversations, editing messages and `ask_human` are not in this slice.
