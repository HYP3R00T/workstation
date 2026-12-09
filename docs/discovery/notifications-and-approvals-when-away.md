# Notifications and approvals when away

> **Other devices are not a priority.** Pending approvals and desktop notifications matter now. Phones, other machines and several clients are only kept possible, see the [overview](overview.md). On a phone, notifications would mainly tell you to come back to the desktop.

What happens when an agent needs you and you may be at another device, or at none. It builds on [Runtime and background service](runtime-and-service.md) and [Connections and multiple devices](connection-and-multi-device.md).

## What the owner decided

- A notification goes to every client connected to that backend, so you can act from wherever you are.
- Ranking clients by priority is pointless.

## Suggested handling

Not agreed, and untested.

- The backend holds the truth about every pending approval and notification. Clients only display it.
- Each backend sends to its own connected clients. Backends don't coordinate with each other.
- The first answer wins. If you answer on the laptop while the phone shows the same request, a second answer is politely refused and the phone's notification clears. Sending the same answer twice does no harm.
- A client that connects or reconnects later shows whatever is still pending, from the stored log. Nothing is lost if no client was connected.
- Repeats are merged so you are not flooded.
- A pending approval pauses only the work waiting on it. Other work carries on.
- An unanswered request expires and counts as refused. Nothing is ever approved automatically by waiting.
- Rules you set in advance can answer routine requests, so fewer reach you.

## Still open

- Later, if there is a phone client: how does a notification reach it when it is closed or in the background? A push service or an open connection would be needed. Not verified.
- How are desktop notifications shown on Linux?
- Does a notification show the details of the request, or hide anything sensitive?
- How long before a request expires?
- Does a pending approval keep a studio awake? See [Studio life cycle and sleep](studio-life-cycle-and-sleep.md).
