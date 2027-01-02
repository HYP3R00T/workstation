---
title: Sound and video
description: Dictation on this computer, and transcripts, speech and clips with an engine you choose.
order: 9
---

## Dictate

It is off, and no microphone shows in the message boxes, until you switch it on: when Workstation asks at the first start, or later in **Preferences, Models & providers**:

1. Switch on **Dictation**.
2. Under it, choose **Download** for the speech model: 477 MB, once, from huggingface.co. A line shows how far it is and how long it still takes. You need not wait there: a notification says when it is ready.

From then on, in any message box:

1. Click the microphone and speak.
2. Click it again to stop. What you said is in the box a moment later. It is never sent by itself. Enter stops it too, and Escape drops the recording.
3. Read it, change what you like, and send it.

A graphics card writes it down when that is quicker. Workstation finds the card by itself, tries it behind your first dictation, and goes on with the processor when there is none or it fails. Under the speech model, **Runs on** says what the last dictation really ran on, how long it took, and why the card was not used if it failed. **Test** beside it finds out without you speaking; the first time a card can take half a minute. **Activity** names the card.

It works the same with Claude Code and with every other model. It understands English only. Nothing you say leaves this computer, and the recording is not kept. On the processor, the model takes about 1 GB of memory while you use it, and gives it back five minutes later. **Delete**, beside the model, takes it off your computer again, and the microphone goes with it.

## Add an engine

For another language, for reading aloud, or to use a service, add an engine in **Preferences, Models & providers**. Nothing else is downloaded.

| Kind | Good for |
| --- | --- |
| A program on this computer | Nothing leaves the computer, and it is free |
| An address that speaks OpenAI's audio format | A server of your own, or a service |
| ElevenLabs | It also says who spoke and when |
| One that a studio brings | Whatever is not covered above |

One engine can both listen and speak, or you choose one for each.

## What you can do then

- **Dictate** with it instead of the built-in model.
- **Have an answer read aloud.**
- **Get a transcript** of a recording. It is saved beside the file. The built-in model does this too.
- **Have a text spoken** into a sound file.

## Video

An agent can make a clip when a studio brings an engine for it. The card shows what the clip would cost, and only your yes starts it.

## Cost

Give an engine its price per hour of sound, or per million letters, and it counts in [your usage](../use/usage.md) and toward your limits.
