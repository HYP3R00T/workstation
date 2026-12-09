# Runtime and background service

Where the agent runtime lives: the part that runs Pi Durable, starts the vendor CLI sub-agents, keeps the event log and handles sleep and wake.

## The choice

| Option              | How it works                                                                     |
| ------------------- | -------------------------------------------------------------------------------- |
| A. Tied to window   | Starts and stops with the desktop window. Simpler, one program                   |
| B. Separate service | Runs on its own. The window connects to it, and can close and reopen at any time |

## What the owner decided

Option B, as the direction (2026-12-08). Overnight work and proactive agents matter, such as the GitHub code factory idea. When the desktop app is open you interact through it. Otherwise the backend keeps working quietly on its own.

What this buys, for example:

- An overnight render or a long agent task survives closing the window.
- Proactive agents can work whenever the machine is on.
- A window crash does not kill the agents.

The later decisions on processes, studios, the supervisor and the socket are in [Service architecture](service-architecture.md).

## How the service starts

Also decided by the owner (2026-12-08):

- The system starts the service at login. On Linux that is a systemd user service, which also restarts it after a crash.
- If the app opens and finds no service, it starts one.
- Closing the window leaves the service running. There is an explicit way to stop it, and optionally a tray icon.

The reason for this order: starting at login means overnight and proactive work does not depend on having opened the app, for example after a reboot. Starting from the app is the fallback.

## A design to revisit

The [first design](../designs/desktop-foundation.md) proposes a runtime that the window starts and stops, and asks for exactly this decision: must work survive closing the app? It now must, so that design needs updating. It already describes the user service alternative and what it adds.

## Suggested

Build a thin service from the start. Moving from a window-tied runtime to a service later is a large change, while making a service behave as if it were tied to the window is easy.

## Edge cases and open questions

Raised by the assistant, none decided.

- Should there be a tray icon, and what should it show?
- On reconnecting, how does the window catch up on output it missed?
- Later you may want a phone, another computer, a terminal client or your own agent harness to connect to the same service.
- Pi Durable allows one writer process per storage, so exactly one runtime must own it.
- Where the service keeps its files, and where its socket goes, is in [Where the service keeps its data](storage-locations.md).
- Where does an approval request raised at 3 a.m. wait, and how are you told? See [Notifications and approvals when away](notifications-and-approvals-when-away.md).
- How does work resume after a restart, a crash or an update?
- The service must accept only you, through a local socket or token, and nothing else on the machine or network.
- What does it use while idle? [Studio sleep](studio-life-cycle-and-sleep.md) covers most of this.
- A systemd user service normally stops when you log out unless lingering is turned on. Is that needed, especially on a server? Check before relying on it.
- What protocol joins window and service, and how is it versioned when one is newer than the other? Taken up in [Connections and multiple devices](connection-and-multi-device.md).
