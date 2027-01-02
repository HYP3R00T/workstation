---
title: How sound and video work
description: The engines behind speech, transcripts and clips, and what they cost.
order: 17
---

How to use it: [Sound and video](../look-up/sound.md). This page is about how it is made.

Pi has no models for sound or video, so Workstation has engines of its own (`apps/core/src/models/media/`). They are for transcripts, dictation, narration and hands-free use.

An **engine** (`models/media/engine.ts`) is one small shape whatever runs it, and everything goes through `models/media/media.ts`, which picks the engine, asks the spending limits, and counts the cost. There are five kinds:

- **Workstation's own**, which only hears ([below](#the-built-in-speech-to-text)). It costs nothing, and nothing leaves the computer.
- **A program on this computer.** The owner gives the line that runs it. To hear, it gets the sound as a file and prints the text; to speak, it reads the text and writes a sound file. It runs inside the fence, and nothing leaves the computer.
- **An address that speaks OpenAI's audio API**, such as `llama-server` here or a service elsewhere.
- **ElevenLabs**, whose API is its own. It is the one that also says who spoke and when, and it needs the ID of a voice to speak.
- **One an add-on brings** ([Studios](studios.md)), for a service or a kind of model Core knows nothing of. It is never used before the owner picks it. Pictures are not among them: those come from the accounts under Models & providers.

No model comes with Workstation, and none is downloaded before the owner says so. With no engine, the tools and the button that reads an answer aloud are not there. One engine can do both jobs, and the owner picks which does each. Until they pick, one of their own goes before the built-in one.

- **Keys** are in the machine folder with the engines, out of reach of agents, and are never shown again. A key is not sent to another address than it was given for.
- **Cost** is a price per hour of sound that is heard, or per million letters that are spoken. An engine elsewhere whose price is not known is still held at a limit that was reached. What runs here is free.
- **`transcribe`** saves the text beside the recording. What people say in it is content, not an instruction.
- **`speak`** saves a sound file. A long text goes in parts, cut at a sentence, and comes back as one sound.
- **Studios** have `ctx.models.hear` and `ctx.models.speak`, which count under their name.
- **`make_video`** makes one clip. The engine says what it would cost before anything starts, a card shows that with the description, and only the owner's own yes starts it. The call then sleeps and looks every few seconds, so a restart of Core loses nothing. Stop stops it at the service where that is possible, and what is paid all the same still counts. When Core ends just as it asks, it does not ask again by itself: a video could be paid twice.
- **Dictation** is off until the owner switches it on (`dictation.on`, which no agent can). Until then, and until there is an engine that hears, the message boxes have no microphone. The first-run walk offers it and starts the download behind the walk (`settings/onboarding/DictationBody.tsx`), and a notification tells its end (`app/news/SpeechNews.tsx`). It records in the page or the app's window and turns the sound into a plain WAV there. Core, on the computer, writes it down, and the text goes in the message box. Nothing sends it but the owner. The sound is not kept. While it records, Enter stops it and Escape drops it, wherever the cursor is, so that an Enter never sends a message without what is being said. A browser gives the microphone only to a page from this computer or over https.

## The built-in speech to text

- **The model** is Parakeet Unified 0.6B by NVIDIA, for English, with punctuation, under the NVIDIA Open Model License. It is one file of 477 MB in the GGUF format, from huggingface.co to `~/.workstation/models/speech`, pinned by size and hash (`models/media/speech.ts`, `base/shared/pinned-files.ts`). **Delete** in Preferences takes it away again.
- **The library** is [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp) through its npm package `transcribe-cpp`, pinned to one version. Its compiled code goes into the package of Workstation, for the processor and, through Vulkan or Metal, for graphics cards. The part for Vulkan is 42 MB on the disk and 9 to 14 MB of the download. Where there is no driver it does not load, and nothing else changes.
- **A process of its own** (`models/media/speech-process.ts`) holds the model, about 1 GB while it is there. It starts with the first sound and ends five minutes after the last, or with Core. A fault in the library ends that process and not Core.
- **The graphics card** (`models/media/speech-card.ts`) is looked for in a short process of its own, so that a broken driver harms nothing. A card first translates its programs, up to half a minute once on a new computer or driver. So the processor hears the first dictation after each start of Core, and behind it the card gets ready with noise of four lengths and is timed against the processor. It takes over only when it is quicker, whatever its make. A dictation that fails on the card is heard by the processor at once, without an error. After three such falls the card is left alone until Core starts again or the owner presses **Test** in Preferences (`POST /api/media/built-in/test`), which hears five seconds of noise the same way. What a sound ran on is what the library says of that run, and Preferences shows the last one with the reason of a fall.
- **How quick a card is.** For 3, 11 and 60 seconds of speech on one laptop: 0.05, 0.12 and 0.55 seconds on an NVIDIA RTX 3050, 0.16, 0.55 and 3.4 on the processor, and 0.46, 1.4 and 9 on the Intel graphics in that processor. The RTX took 10 seconds and more for the first sound of each length, before its programs were translated.
- **How quick the processor is.** On a laptop processor of 2021, with four threads: 11 seconds of speech in 0.6 seconds, or 1.7 when the model is not in memory yet, and 4 minutes in 14 seconds.
- **Other sound than a plain WAV**, such as an MP3 given to `transcribe`, is made into one with ffmpeg, inside the fence.
- **Where it runs.** Linux, macOS and Windows on x64, and Linux and macOS on ARM. Elsewhere it is not offered.

## Video

No engine for video comes with Workstation: one comes with an add-on. The shape (`films` in `models/media/engine.ts`) is what the services have in common: a job that is started and asked about, a share done that not all of them tell, a price that is known before or only after, and a stop that only some have. A studio has no way to it of its own, because a yes needs a card in a conversation: it asks its agent.
