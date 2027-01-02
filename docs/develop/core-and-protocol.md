---
title: Core and its protocol
description: Sign-in, the event stream, sends and crashes, model providers, and the engine that wraps pi.
order: 3
---

Core is one background process on this computer. It runs every agent and owns every file; the web app, the terminal client and studios are clients of it. The message shapes are in `packages/protocol`, and Core checks what it receives against them. The routes are in `apps/core/src/http/routes`, one file per topic.

## Running and stopping

Core listens on 127.0.0.1 only, unless the owner opens it to [their other devices](parts.md#on-a-phone), and writes its address and process ID to `~/.workstation/core.json`, which other programs read to find it. One Core runs per machine folder and per owner's folder. Each lock is an SQLite file held open exclusively, so the operating system drops it when the process dies and a crash never leaves a stale one.

On SIGTERM or SIGUSR2 Core stops gracefully: no new turn starts, scheduled messages wait, and running turns get up to 90 seconds (`WORKSTATION_DRAIN_SECONDS`) to end. A turn still running then continues when Core starts again. A turn waiting for the owner's answer does not hold it up. A second signal, or Ctrl+C, stops at once.

## Sign-in

- A browser sends a cookie to every port of a computer, so a page an agent serves on `127.0.0.1` receives the sign-in's cookie when it is opened. The cookie alone therefore only reads. The first page opened with a sign-in makes a key, keeps it in the storage of its own address, tells Core (`POST /api/session/page`, where the first key holds), and sends it with every change. It keeps the key before it tells Core, so a page that closes in between does not lose the sign-in. The same sign-in cannot be used at another address; a new login link is needed there.
- The owner token is a random file only the owner can read. A program that can read it may ask for a login link; `workstation login` does. Agents' programs cannot ([Safety](safety.md)).
- A login link carries a one-time code that lasts five minutes. Opening it gives that browser its own session: an `HttpOnly`, `SameSite=Strict` cookie for 30 days. Core keeps only a hash of it. The 30 days start anew, once a day at most, when its page changes something, or opens and says its key: that takes the page's key, so a cookie that got away does not keep itself alive.
- A browser without a session can ask for one instead (`safety/auth/asks.ts`): `POST /api/sign-in-asks` gives it a code to show and a secret to collect with, the owner presses Allow in a window that is signed in, and the browser gets a login code. What was asked for stays in the address after the `#`, so a link to a place in the app still leads there after signing in. With no window open, `workstation login` is the way in.
- A link is for a browser unless it was asked for the command, a desktop app or a phone. A phone's QR code has such a link too. Such a session goes on when the browser version is off ([The app and its parts](parts.md#the-browser-version)).
- Sessions are listed in Preferences and can be ended one by one, which also closes that browser's live lines.
- Attempts are limited to ten a minute, for each device on the home network by itself. Core answers only its own host names, refuses a change asked for by another site's page, and sends a strict content security policy.

## Events

A page hears of changes on live lines, `GET /api/events?conversation=<id>`: one for the app, one for each conversation it shows, and one for each open shell. They are WebSockets, because a browser gives all its tabs together six ordinary connections to one address; as event streams, three tabs held them all and a fourth never opened. Core only talks on them; what a page has to say comes as ordinary requests. The terminal client, which has no such limit, reads the same events as a stream. Every connection starts with a `snapshot`: the newest messages, what is happening now and the answer so far. Then:

- `items`: messages added since, each with a number that only grows, so one that arrives twice does no harm.
- `live`: busy or idle, running tools, queued messages, questions waiting, why the last answer failed.
- `text`: the answer as it is written, with the position each piece goes at. A page whose text does not fit asks for a new snapshot.
- `workspace`, `providers` and the like, whenever they change.
- `plans`: how much of a subscription is used changed, at most once a second. It carries nothing; the page reads the numbers again, as it also does each minute.
- `ping` every 10 seconds. A page that hears nothing for 25 seconds connects again. A client more than 4 MB behind is cut off and connects again.

Messages come in pages of 30, older ones as the owner scrolls up. Long texts come cut (a tool's output at 2,000 characters, an answer at 20,000) and are fetched whole on asking.

## Sends and crashes

The page gives every message an ID of its own and keeps it until Core has it. Sending it again with the same ID returns the first one and never runs it twice. After a crash, Core opens the store again, marks the answer that was cut off, and asks the model again.

A message sent while an agent works waits for the answer, or joins the work under way when it is sent as a steer. On Claude Code a steer does not wait for a long step ([How a conversation runs](claude-code.md#how-a-conversation-runs)).

## Model providers

Core lists the providers Pi ships and runs their own sign-ins, so a provider Pi adds appears by itself. Credentials are kept only in the machine folder and never appear in a response, an event or a log. Keys in the shell's environment and other tools' login files are never picked up.

The owner can add to those providers (`apps/core/src/models/providers/own-providers.ts`, kept in `core/providers.json` on this computer, without keys):

- **Models at an address**, such as a local server, which must speak OpenAI's chat API. Its list of models is read when it is added and on the refresh button. A server rarely says what a model can do, so the owner sets whether it sees images, whether it thinks, and its context.
- **Another account** at a provider, signed in to on its own. It is the same provider under an id such as `openai-codex~2`, with its own models in the picker and its own usage. The model menu shows a provider's accounts as one, with the account to choose below the models; choosing one sets the same model under the other id, and one that lacks the model cannot be chosen. A reached limit never moves work to another account at the same provider.
- **Newer models a provider lists** before Pi's catalog has them, read on the refresh button with an API key. A newer version of a known family is taken to work as the newest known one does. A model nothing is known about is left out.

With a sign-in, only what a provider offers other programs is read. Radius has a list for its accounts, read when Core starts, after a sign-in and on the refresh button. GitHub Copilot's comes along each time its access is renewed. Claude and ChatGPT have none, so their new models come with a new Pi, and neither says how much of a plan is used except in its answers.

A conversation has its own model and thinking level. Until a level is chosen, it is medium. With no provider connected, the echo model answers with what was typed. `WORKSTATION_SCRIPTED=1` adds the scripted model (`apps/core/src/models/scripted`), which answers the same way every time and is what tests and drills use.

Core asks a **background model** for its own small jobs: naming conversations, and deciding when no account has a decision model. Unless one is picked in Preferences, it is the newest small model of the owner's accounts, from a subscription before a paid key and from the picker before the rest (`apps/core/src/models/providers/background.ts`), and Preferences names it. Off means Core asks no model on its own. What these calls spend is counted on the conversation they were for, and the usage by model lists it as `background: titles` and `background: decisions`. What learns has a choice of its own ([Learning](learning.md)).

The owner can also choose a model for **helpers**, the agents another agent starts, and one for the **summary** of a long conversation. A model named in the call or in the agent's own file comes before the one for helpers. Durable has no setting for the summary, so Core turns that one call to the chosen model (`conversation/runs/summaries.ts`); when it fails, does not fit or is at a spending limit, the conversation's own model writes it.

**Decisions** are typed questions about some data: yes or no, one of several, a place on a scale (`apps/core/src/models/providers/decisions.ts`). The `decide` tool and Core itself ask through the same function. A decision model answers with odds. Without one the background model answers in the same shape, without odds, and an answer that does not fit the question is an error, never a guess. Every answer names the model that gave it.

**Claude's cache** keeps what a conversation sent for five minutes, or for an hour at a higher price: storing costs 2 times the price of input instead of 1.25, reading 0.05 times on Opus 5.6. The hour pays only when the next message comes after five minutes and within the hour. By those prices, always asking for it makes a job done in one go about 30% dearer, and one that is returned to every twenty minutes about 55% cheaper; with the rule here the first costs nothing more and the second about 35% less. So a conversation gets the hour once its last two pauses were that long, and goes back to five minutes after a pause of more than an hour (`apps/core/src/models/providers/longer-cache.ts`). Helpers never get it. It applies to Anthropic itself, with an API key. Claude Code sees to its own cache. When the guess is wrong, the loss is what was stored at the higher price until the next long pause.

When a subscription reaches its limit, the same request goes to the closest model by price in the owner's picker on another signed-in subscription, until the limit resets. A paid API key is never used in its place.

## The engine

Workstation runs on Pi Durable, which changes often. Only `apps/core/src/models/engine` imports Pi packages, and everything above it uses Workstation's own types, so an upgrade is fixed in one place.

- Pi packages are pinned to exact versions and upgraded on purpose. See [Upgrading pi](pi-upgrades.md).
- Durable's own settings keep its values, except the few that Preferences offers by name. A value that an older version saved under "Engine overrides" stays in the file and is not used.
- Durable cannot open a store that a newer version wrote. Core then stops with a message that says what to do.
