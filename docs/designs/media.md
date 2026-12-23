# Sound

Pi has no models for sound, so Workstation has engines of its own (`apps/core/src/media/`). Rajesh asked for it on 2026-12-23: transcripts of calls, dictation, narration and hands-free use.

An **engine** (`media/engine.ts`) is one small shape whatever runs it, and everything goes through `media/media.ts`, which picks the engine, asks the spending limits, and counts the cost in Usage. There are three kinds:

- **A program on this computer.** Rajesh gives the line that runs it. To hear, it gets the sound as a file and prints the text; to speak, it reads the text and writes a sound file. It runs inside the fence, and nothing leaves the computer.
- **An address that speaks OpenAI's audio API**, such as `llama-server` here or a service elsewhere.
- **ElevenLabs**, whose API is its own. It is the one that also says who spoke and when, and it needs the ID of a voice to speak.

No engine or model comes with Workstation, and none is downloaded. With no engine, the tools, the microphone and the button that reads an answer aloud are not there. One engine can do both jobs, and Rajesh picks which does each.

- **Keys** are in the machine folder with the engines, out of reach of agents, and are never shown again. A key is not sent to another address than it was given for.
- **Cost** is a price per hour of sound that is heard, or per million letters that are spoken. An engine elsewhere whose price is not known is still held at a limit that was reached. What runs here is free.
- **`transcribe`** saves the text beside the recording. What people say in it is content, not an instruction.
- **`speak`** saves a sound file. A long text goes in parts, cut at a sentence, and comes back as one sound.
- **Studios** have `ctx.models.hear` and `ctx.models.speak`, which count under their name.
- **Dictation** records in the browser, turns the sound into a plain WAV there, and puts the text in the message box, where Rajesh reads it before he sends it. The sound is not kept. A browser gives the microphone only to a page from this computer or over https.
