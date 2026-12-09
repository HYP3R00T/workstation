# Connections and multiple devices

> **Keep the door open, not a priority.** The desktop client on one machine comes first, see the [overview](overview.md). Only the local connection between window and service is needed now. Phones, other machines and multiple clients are possibilities the design should not block.

How clients reach the [background service](runtime-and-service.md).

## Possibilities the owner wants kept open

None of this is being built now.

- Several backends (the laptop, perhaps a cloud server, all on the same Tailscale network) viewed from several clients, for one user only. The desktop app is just one client.
- Using it from a phone, remotely, over Tailscale as a secure way to connect. A phone client would be text only: conversations and notifications, so you know when to go back to the desktop. Probably no studios on it at all, and no video playback, since the screen is small and streaming previews would be another headache. Not decided in detail.
- Delegating work to another machine running the same backend, with one interface showing what every machine is doing, because one machine has limited resources.

For the phone, the owner has raised two forms: an Android app, perhaps built with Tauri, or instead a progressive web app, a web page used as the client, with notifications in the page or as the web app's own.

**Suggested and unverified:** the web app fits the connection below, since the phone is then just another web client of the backend. Web push generally needs HTTPS and a push service, and whether Tailscale's HTTPS certificates are the way to get that is not checked. Background notifications depend on the phone's browser and system. A question for later.

## Connection choices

Suggested, reasoned through and untested.

| Choice                                                     | For                                                                 | Against                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Unix socket                                                | Very safe, this machine only                                        | The web page inside Tauri cannot open one, so Rust would relay. No remote clients on its own |
| Network port, HTTP and WebSocket                           | Works for the app, a browser, a terminal client, a phone, a harness | Needs a token                                                                                |
| App starts the service and talks over its input and output | Simple                                                              | Rejected, since it ties the runtime to the window again                                      |

Messages would be JSON over HTTP and WebSocket, optionally in JSON-RPC form. gRPC is heavier and awkward from a browser.

**Recommended:** a port with:

- a token kept in a file only you can read
- an event cursor, so a reconnecting client asks for everything after the last event it saw, using the same stored event log
- a version handshake between client and service
- loopback only by default, with a Unix socket possible later as a second way in

## Keeping other machines possible

Suggested guardrails for the design, not things to build.

- Each machine runs its own service with its own storage. Pi Durable allows one writer per storage, so storage is never shared between machines.
- Every project belongs to one machine. A client connects to many services, with no central hub at first.
- Nothing local leaks into the protocol: no assumption of localhost, no absolute local paths in messages, and identifiers say which machine they belong to.

## Security

Suggested.

- Tailscale gives encrypted connections and knows which device is which. Being on the network is not the same as being allowed, so keep our own token, and optionally add Tailscale access rules.
- Never expose the service to the open internet.

Tauri 2 states support for Android and iOS. Verify that before relying on it.

## Still open

- How does a studio's web interface load from a remote machine?
- How is a task placed on a machine? Choosing by hand first, rules later?
- How are files and footage reached from another machine?
- What happens to a project while its machine is down?
- Does a project ever need to move from one machine to another?

Update (2026-12-09): the owner decided the app connects over a local socket file inside `~/.workstation`, with no TCP port by default. See [Service architecture](service-architecture.md). This supersedes the loopback-first suggestion above.
