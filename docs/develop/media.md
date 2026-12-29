---
title: How sound and video work
description: The engines behind speech, transcripts and clips, and what they cost.
order: 17
---

How to use it: [Sound and video](../look-up/sound.md). This page is about how it is made.

Pi has no models for sound or video, so Workstation has engines of its own (`apps/core/src/models/media/`). They are for transcripts, dictation, narration and hands-free use.

An **engine** (`models/media/engine.ts`) is one small shape whatever runs it, and everything goes through `models/media/media.ts`, which picks the engine, asks the spending limits, and counts the cost in Usage. There are four kinds:

- **A program on this computer.** The owner gives the line that runs it. To hear, it gets the sound as a file and prints the text; to speak, it reads the text and writes a sound file. It runs inside the fence, and nothing leaves the computer.
- **An address that speaks OpenAI's audio API**, such as `llama-server` here or a service elsewhere.
- **ElevenLabs**, whose API is its own. It is the one that also says who spoke and when, and it needs the ID of a voice to speak.
- **One an add-on brings** ([Studios](studios.md)), for a service or a kind of model Core knows nothing of. It is never used before the owner picks it. Pictures are not among them: those come from the accounts under Models & providers.

No engine or model comes with Workstation, and none is downloaded. With no engine, the tools, the microphone and the button that reads an answer aloud are not there. One engine can do both jobs, and the owner picks which does each.

- **Keys** are in the machine folder with the engines, out of reach of agents, and are never shown again. A key is not sent to another address than it was given for.
- **Cost** is a price per hour of sound that is heard, or per million letters that are spoken. An engine elsewhere whose price is not known is still held at a limit that was reached. What runs here is free.
- **`transcribe`** saves the text beside the recording. What people say in it is content, not an instruction.
- **`speak`** saves a sound file. A long text goes in parts, cut at a sentence, and comes back as one sound.
- **Studios** have `ctx.models.hear` and `ctx.models.speak`, which count under their name.
- **`make_video`** makes one clip. The engine says what it would cost before anything starts, a card shows that with the description, and only the owner's own yes starts it. The call then sleeps and looks every few seconds, so a restart of Core loses nothing. Stop stops it at the service where that is possible, and what is paid all the same still counts. When Core ends just as it asks, it does not ask again by itself: a video could be paid twice.
- **Dictation** records in the browser, turns the sound into a plain WAV there, and puts the text in the message box, where the owner reads it before they send it. The sound is not kept. A browser gives the microphone only to a page from this computer or over https.

## Video

No engine for video comes with Workstation: one comes with an add-on. The shape (`films` in `models/media/engine.ts`) is what the services have in common: a job that is started and asked about, a share done that not all of them tell, a price that is known before or only after, and a stop that only some have. A studio has no way to it of its own, because a yes needs a card in a conversation: it asks its agent.
