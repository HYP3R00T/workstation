# Workstation desktop foundation

**Author** — Rajesh Das  
**Date** — 2026-12-08  
**Status** — Proposed

## Overview

The first Workstation design establishes a Linux desktop app that can connect to AI providers, keep a conversation across restarts, and let a studio steer that conversation. Tauri and a Vite-built TypeScript frontend provide the desktop interface. A Node process owns Pi Durable and uses Pi AI for provider and model access.

The first studio is a bundled range selector. It exercises the same interaction that a video review studio will need later. The user commits a precise range, the agent receives it in the current conversation, and the user can approve or deny a proposed action.

## The problem

Today, personal workflows can spread across a chat, a separate dashboard, and scripts. A decision made in one place has to be carried into another. Workstation needs to show that chat and a purpose-built view can share a conversation and that both can recover after the app or runtime exits. It also needs to let the user bring their existing provider accounts, including accounts that use browser sign-in.

## Goals

1. Start Tauri, its Vite frontend, and one Node runtime through a single development entry point. The app reports when the runtime has opened its local store and explains a startup failure.
2. Connect a provider with an API key and another through browser sign-in. Show available models, let the user switch the model for the next turn in the same conversation, and restore both connections and the conversation on reopen.
3. Commit a structured range from a bundled studio into the active conversation. Show the agent’s proposed note write in the trusted chat UI. Approval writes one note, and denial leaves storage untouched.
4. Verify that a lost submission response can be retried without adding a duplicate turn. Verify the transcript and pending approval state after restarting the runtime.

## Non-goals

- Third-party studio installation, agent-authored studio previews, and a public studio SDK.
- Scheduled work and triggers, standalone or remote clients, and multiple runtime writers.
- A full video editor or playback engine. WebKitGTK playback and scrubbing are candidates for a separate spike.

## Three checkpoints

### 1. Desktop and runtime boot

Given a Linux development checkout, starting Workstation opens a Tauri window and starts the Node runtime. The runtime opens the Pi Durable store and reports readiness. A second runtime pointed at the same store cannot become a second writer. Quitting the app closes the runtime and allows the store to reopen on the next launch.

### 2. Provider setup and saved chat

- **API key.** The user selects a provider in the trusted settings view, enters a key, and checks the connection. Workstation stores the credential through a Linux keyring-backed adapter and displays the models available through Pi AI.
- **Browser sign-in.** The user selects a provider and starts sign-in. Pi AI drives the provider flow and Tauri opens the system browser. Workstation presents device codes or manual prompts when the provider needs them. The runtime stores the resulting credential and handles refresh through Pi AI where the provider supports it. Cancelling or expiring the flow returns the user to settings.
- **Acceptance.** Send a message using each provider in the same conversation. Reopen the app, recover the transcript and model selection, and confirm both saved connections are usable.

### 3. Studio steering and approval

Given an active saved conversation, committing a range sends the exact selected values to that conversation. The agent proposes a note write and the trusted chat UI shows the pending approval. Denial writes nothing. Approval writes one note. Restart the runtime with an approval pending and verify that the user can see its recorded state without triggering the write again.

## Open questions

| Decision                               | What needs to be settled                                                                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime lifetime and transport         | The working proposal is a shell-managed child over inherited pipes. Decide whether work must survive desktop exit or accept an independent local client in this release. Either requirement changes the process and transport design. |
| Provider starting pair and package pin | OpenRouter by API key and OpenAI via Sign in with ChatGPT are candidates. Verify the browser flow and model support against the Pi AI version that works with the pinned Durable release.                                             |
| Credential storage                     | Choose the Linux keyring integration and how setup behaves when the keyring is absent or locked.                                                                                                                                      |
| Submission and studio state            | Decide whether committing a range updates the studio document and submits the action in one operation, or exposes two outcomes when one operation fails.                                                                              |
| Approval recovery                      | Verify the pinned Durable hook behavior across restart. Decide how pending approvals expire and how the UI reports a write interrupted after approval.                                                                                |
| Linux packaging                        | Choose the first package format and the method for shipping Node. Verify an installed launch on Linux without a system Node installation.                                                                                             |

## Technical plan

```text
Trusted settings and chat    Bundled range selector
           |                          |
           +--- Tauri webview bridge --+
                       |
                inherited pipes
                       |
                 Node runtime
                  /     |     \
             Pi AI   Durable   Studio actions and approvals
               |        |
          Linux keyring  SQLite

Browser sign-in: Node requests an open, Tauri opens the system browser,
and the provider's flow completes back in Node.
```

### Desktop and runtime

`apps/desktop` contains the Vite frontend and `src-tauri`. `packages/runtime` contains the Node entry point, the Workstation RPC handlers, the provider registry, and the Durable adapter. The repository's mise configuration pins the toolchain. The development command starts Vite and Tauri, then Tauri launches Node. Frontend reloads reconnect to the existing child. A deliberate runtime reload closes the child before starting another.

Use Pi Durable 1.8.0 as the initial integration baseline. Verify the compatible Pi AI and Chord versions before locking the dependency set. If the chosen browser sign-in requires a different compatible set, record that dependency decision before changing the baseline.

The working transport is bounded, versioned JSON messages over inherited pipes. Standard output carries protocol messages and standard error carries diagnostics. Rust validates the caller's permissions, forwards requests, and reports child status. Node obtains exclusive ownership of the store before opening the Harness and acknowledges readiness after checking the protocol version. On unexpected exit, pending requests report a disconnect and the UI offers a restart. On quit, Tauri gives Node time to close the Harness and then reaps the child. A development test should also kill the parent abruptly and verify that a replacement can open the store safely. [Tauri sidecar documentation](https://v2.tauri.app/develop/sidecar/)

### Provider setup

Node builds a Pi AI model registry and passes it to the Durable adapter. The trusted settings view lists the providers and authentication methods exposed by the installed release. It displays connection state and available models. Store provider and model preferences as ordinary app settings. Store API keys and OAuth credentials through a Pi AI credential-store adapter backed by the selected Linux keyring. Serialize credential updates, refresh, and sign-out per provider so a late refresh cannot restore a removed credential. [Pi AI provider and authentication documentation](https://github.com/earendil-works/pi/blob/main/packages/ai/README.md)

- **API key.** Settings starts a provider setup attempt. Node requests the provider's required fields, and settings sends the entered values over the trusted bridge. The runtime saves the credential through the credential-store adapter and checks the connection. Report credential availability and a successful provider request as distinct states. The first can succeed with an invalid key or an account that lacks access to the selected model.
- **Browser sign-in.** Node starts the provider-owned Pi AI flow and associates prompts and progress with one sign-in attempt. A browser-open request from that active attempt goes through Tauri to the system browser. If the flow uses a callback, Pi AI receives it in Node. If it uses a device code or a manual prompt, the settings view shows the prompt and returns the response to that attempt. Pi AI handles the credential exchange and refresh where supported. Cancel, timeout, or runtime exit ends the attempt. A reply for an ended attempt cannot complete a later one. [Tauri Opener documentation](https://v2.tauri.app/plugin/opener/)

The provider bridge needs operations to list providers and models, start or cancel setup, answer a prompt, check the connection, and sign out. It returns status and model descriptors. Only the trusted settings view can supply credential material or respond to sign-in prompts. Provider keys, tokens, and prompt answers stay out of logs. A provider sign-out can leave a saved conversation's model unavailable. Prompt the user to reconnect or select another model before its next turn.

### Conversation, studio, and approval

The chat selects a Workstation model reference consisting of a provider ID and a model ID. The runtime captures that choice for each accepted submission so a later model change applies to a later turn. Submit returns a durable acceptance result. Each action has a stable request ID, and the retry path reuses that ID. Establish the watch from a stored snapshot boundary so an event between the snapshot and the live stream cannot disappear on reconnect. Partial token previews can be rebuilt from the stored conversation.

The bundled studio sends a validated range through its scoped bridge. The host resolves the active conversation and studio identity from the caller context. The submission carries a copy of the committed values. The typed studio document stores the current selection and its revision. A conflict returns the current revision so the view can reload. The open question above covers whether saving the document and accepting the action should share a commit boundary.

The tool asks for approval before writing. A pending approval identifies a specific conversation, tool call, and proposed action. The trusted chat view resolves it, and repeat decisions return the stored outcome. A denial or expiry prevents the write. After an interruption, display the approval decision and the tool outcome independently. The proposed note write uses a stable action identity so the runtime can check for a recorded write before attempting recovery. Verify the pinned Durable release's approval and interrupted-tool behavior before committing to a recovery policy. [Pi Durable documentation](https://github.com/earendil-works/pi/blob/main/packages/durable/README.md)

### Decisions that affect the first build

- **Before desktop boot.** Confirm the runtime lifetime requirement and pick the first Linux package format. The packaged launch verifies that the selected release can start its Node child without a system Node installation.
- **Before provider setup.** Verify compatible Pi package versions and select the two initial providers. Choose the keyring adapter and decide whether an unavailable keyring blocks setup or offers an explicitly session-only connection.
- **Before studio and approval.** Verify whether the adapter can combine a studio document update and action acceptance. Choose the expiry policy and how interrupted writes are reconciled. A kill-and-restart test during each operation should determine whether the displayed state matches the stored state.

## Alternatives considered

### Inherited pipes

Tauri launches Node and exchanges framed messages over the child's standard input and output. The shell gets a private connection through process creation, with no listener address to publish. Workstation still needs message framing, a startup handshake, and a way to recover subscriptions after the child restarts.

This is the working proposal for the desktop-owned runtime. It needs a new connection mechanism if another process must attach independently. Work that must continue after Tauri exits also needs a different process owner.

### Unix domain socket

Node listens on a socket in a user-owned runtime directory. Tauri and any permitted local client connect to it. This lets an independent client attach and gives developers a way to inspect a running runtime without relaunching it. The design needs rules for socket ownership, client access, and cleanup after a crash. The socket itself leaves process supervision to the host or a service manager.

Deferred for the first slice because the bundled chat and studio already connect through Tauri. Revisit if a separate local app or CLI needs to attach to the same runtime.

### Loopback HTTP or WebSocket

Node listens on loopback and serves requests and updates over HTTP or WebSocket. Standalone clients can use familiar browser and development tools. The runtime needs endpoint discovery, client authentication, and browser origin checks. A local address alone gives other processes on the machine a route to the listener.

Deferred for the first slice because the bundled studio can use the Tauri bridge. Revisit if a standalone web studio needs direct access. An OAuth provider's temporary browser callback serves the sign-in attempt. The Workstation RPC can still use pipes.

### Independently managed runtime

A user service starts Node and keeps it running across desktop sessions. The shell attaches when opened, and the service remains the sole store owner. This fits unattended triggers or work that continues when the window closes. It adds service startup, upgrade coordination, reconnect handling, and a local client access policy.

Deferred for the first slice because scheduled and unattended work is outside its scope. Revisit if the product needs to run jobs with the desktop closed. The process lifetime decision can be made separately from the choice between socket and HTTP transport.

## Detailed implementation plan

The paths below are the proposed file inventory for the three checkpoints. Resolve each checkpoint's open decisions before implementing the files that depend on them. Any extra packaging files belong in this inventory once the Linux format and Node launcher are chosen.

### Checkpoint 1 — Desktop and runtime boot

Confirm that the runtime can end with the desktop session. Select the package manager, Node launcher, and first Linux package format before locking the corresponding build configuration.

| Files                                                                                                                                                                    | Planned change                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mise.toml`, `mise.lock`                                                                                                                                                 | Pin Node, Rust, and any package-manager tool needed to reproduce the development setup.                                                                                                    |
| `package.json`, package-manager workspace file and lockfile                                                                                                              | Define the desktop and runtime packages, the single development command, and the agreed dependency pins. Record the exact workspace and lockfile names when the package manager is chosen. |
| `.gitignore`                                                                                                                                                             | Exclude dependency trees, frontend output, and Rust build output from version control.                                                                                                     |
| `apps/desktop/package.json`, `apps/desktop/tsconfig.json`, `apps/desktop/vite.config.ts`, `apps/desktop/index.html`, `apps/desktop/src/main.ts`                          | Build the Vite frontend and show startup, ready, or failure state in one window. The Vite dev server and Tauri use the same configured URL.                                                |
| `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/Cargo.lock`, `apps/desktop/src-tauri/build.rs`, `apps/desktop/src-tauri/tauri.conf.json`                    | Define the Rust build, Vite launch and build hooks, and Linux release assets. Add the bundled Node launcher once its distribution format is chosen.                                        |
| `apps/desktop/src-tauri/src/main.rs`, `apps/desktop/src-tauri/src/runtime.rs`                                                                                            | Register the bridge and supervise one child. Start it with the app data path, negotiate readiness, propagate disconnects, and close and reap it on quit.                                   |
| `apps/desktop/src-tauri/capabilities/main.json`                                                                                                                          | Give the initial trusted window access to the bridge it uses. Extend these permissions for provider settings at checkpoint 2.                                                              |
| `packages/runtime/package.json`, `packages/runtime/tsconfig.json`, `packages/runtime/src/main.ts`, `packages/runtime/src/protocol.ts`, `packages/runtime/src/durable.ts` | Build the Node entry point, route bounded messages, and open the SQLite-backed Harness only after obtaining the store lock. Keep Durable-specific calls in the adapter.                    |
| `packages/runtime/test/lifecycle.test.ts`, `docs/development.md`                                                                                                         | Exercise startup and shutdown against a temporary store. Document prerequisites, the launch command, store location, packaging, and failure diagnostics.                                   |

**Verification.** Start from a clean checkout using the documented command. Check that a second process cannot open the same store as writer, that normal shutdown allows a reopen, and that a replacement can recover after the desktop process dies. Launch the packaged app on Linux without system Node and verify the readiness handshake.

### Checkpoint 2 — Provider setup and saved chat

Choose the two starting providers after verifying both authentication paths against the pinned Pi AI and Durable pair. Choose the keyring adapter and decide how a locked or unavailable keyring affects setup.

| Files                                                                                                                                                              | Planned change                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/runtime/src/providers.ts`, `packages/runtime/src/credentials.ts`, `packages/runtime/src/preferences.ts`                                                  | Register provider factories and model discovery, adapt the selected keyring to Pi AI's credential store, and persist non-secret model preferences. Track sign-in attempts and serialize credential writes, refresh, and deletion per provider.                                      |
| `packages/runtime/src/protocol.ts`, `packages/runtime/src/durable.ts`                                                                                              | Add provider setup, status, and model selection requests. Accept chat with a stable request ID, bind the chosen model at acceptance, and expose a stored snapshot plus subsequent events.                                                                                           |
| `apps/desktop/src/provider-settings.ts`, `apps/desktop/src/chat.ts`, `apps/desktop/src/main.ts`                                                                    | Add provider settings and chat. Show API-key fields when requested by the provider, display browser sign-in progress, accept device-code or manual prompts when needed, and expose cancellation and sign-out. Show the model picker and stream replies into the saved conversation. |
| `apps/desktop/src-tauri/src/runtime.rs`, `apps/desktop/src-tauri/capabilities/main.json`, `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/Cargo.lock` | Route auth requests through the trusted settings bridge and open provider authorization URLs in the system browser. Include the dependency and permission changes for browser opening.                                                                                              |
| `packages/runtime/test/providers.test.ts`, `packages/runtime/test/conversation.test.ts`, `docs/development.md`                                                     | Test authentication and conversation behavior with a scripted provider and temporary stores. Describe real-account smoke tests for both auth methods without recording keys, tokens, or prompt answers.                                                                             |

**Verification.** For API-key setup, check that a valid key can complete a model request and that an invalid key gives actionable feedback. For browser sign-in, complete one real flow and test cancellation, expiry, and a reply arriving after cancellation with the scripted provider. Send one turn through each connection in the same conversation. Reopen the app and check the transcript, selected model, and both connections. Verify that sign-out persists and that a lost submission acknowledgment can be retried with the original request ID.

### Checkpoint 3 — Studio steering and approval

Verify the pinned Durable APIs for document updates and approval recovery. Decide whether saving the range and accepting the action share a commit. Set the pending approval expiry and define how the runtime checks for a note write interrupted after approval.

| Files                                                                                                                                          | Planned change                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `studios/selection/src/view.ts`, `apps/desktop/src/main.ts`, `apps/desktop/package.json`                                                       | Add and mount the bundled range selector. Display the saved range and the result of committing it. Wire the studio into the app build.                                                                                                    |
| `apps/desktop/src-tauri/src/runtime.rs`, `apps/desktop/src-tauri/capabilities/main.json`, `apps/desktop/src-tauri/capabilities/selection.json` | Add the scoped studio bridge. Rust identifies the calling view, binds it to the active conversation, and limits it to its own action and document operations.                                                                             |
| `packages/runtime/src/studio.ts`, `packages/runtime/src/approval.ts`, `packages/runtime/src/protocol.ts`, `packages/runtime/src/durable.ts`    | Validate and persist the range action with the exact values committed. Expose the studio document revision. Register the note tool and its approval hook, persist approval state, and associate each write with a stable action identity. |
| `apps/desktop/src/chat.ts`                                                                                                                     | Show the submitted range and pending note proposals in chat. Keep the approval decision and write result visible as separate states.                                                                                                      |
| `packages/runtime/test/studio-approval.test.ts`, `docs/development.md`                                                                         | Exercise the range-to-conversation path, denial, approval, duplicate decisions, and interruption. Record the steps to verify this flow in the desktop app.                                                                                |

**Verification.** Commit a range, edit the local selection, and confirm the agent sees the committed values. Verify denial produces no note and approval produces one. Restart Node with an approval pending and confirm chat restores its state. Interrupt the tool after approval and confirm the UI reports the recorded outcome or an unresolved write without creating a duplicate. Confirm that the studio cannot invoke provider settings or resolve an approval.

## Changes from the concepts brief

The brief set aside a provider picker and assumed one locally configured provider for the spike. The subsequent design discussion brought provider settings, API-key setup, browser sign-in, and model switching into checkpoint 2. That adds a trusted provider settings interface and a credential-store adapter backed by the Linux keyring. The technical plan also specifies SQLite as the initial local store.

_Drafted with EGM_
