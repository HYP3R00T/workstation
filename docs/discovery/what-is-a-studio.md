# What is a studio?

Still being worked out together. What a studio is for is becoming clear, and its interface technology is decided. What else it is made of is not, and the suggestions below are not agreed.

## What the owner says

- A studio is a custom front end designed for your own use case and preferences. Others may not need or like it, and that is the point.
- It is deeply tied to the agent. Something that is not agentic would be built as a separate application, not as a studio.
- A studio can be thought of as a project. The conversations and the studio interface are the ways of interacting with it.
- Underneath it is a path where the source code lives: one primary path where code changes happen, and other paths the agent may access. For video editing you add the video folder and tell the agent it can work there.
- The studio has its own source code that can be changed quickly. It should not be heavy.
- You give feedback through the interface. What doesn't work, you ask the agent to change, so the agent must be allowed to change the studio itself.
- At first the technology was unclear: perhaps a simple Vite project, with React if needed, or plain JavaScript or TypeScript. This was decided later, see below.
- The reference studio is pragmatic rather than the best engineering, and it was developed step by step. That is the style wanted: pragmatic, iterate, customise.
- Studios can be shared, so others can clone or fork them and make them their own.

## One video studio, many videos

**Decided by the owner (2026-12-08):**

- There is no separate studio for each video. One video studio handles different videos, and the design must accommodate both the studio and the work on each video.
- One video is edited at a time. When it is done, the temporary files made while iterating through versions are deleted. Originals and final outputs are kept, see [cleanup](project-data-and-cleanup.md).
- The reference studio gives the sense of what is wanted: it keeps many episodes inside one studio and cleans up its own generated files.
- Everything is agentic. When something is broken or flawed, you ask the agent to fix the studio. That is the point of having the studio inside Workstation.

**Suggested:**

- The studio's code lives in one place. Each video is a work item inside it, with its own data folder (versions, notes, events, scratch files), its own conversation boundary and its own [cleanup](project-data-and-cleanup.md). See the boundaries in [Studio events and conversations](studio-events-and-conversations.md).
- One video at a time is the expected use, but the layout should not forbid more.
- Because one studio is used all the time and the agent edits it, preview before applying and rollback matter more.
- If the studio changes while a video is half edited, that video's stored data must stay readable.

## Folders: no special design yet

**Decided by the owner (2026-12-09):**

- Media is not code, so it does not live in the code projects folder. It goes in a separate place in the home directory, perhaps something like `~/Videos` or `~/YouTube` (name not decided), possibly with a shared assets folder for headshots, logos and downloaded material.
- The agent can simply be allowed these folders. They need no special design now, and the details are settled when the video studio is built.
- The current concern is only how a studio interacts with the agent. Video is the worked example.

## The reference studio

A private reference studio shared with the owner. "Read" means seen in it, "inferred" means our interpretation. Its tests were not run by us.

**Paths.** Read: there is no configuration file and no setting for a primary path and allowed paths. Environment variables with defaults name the folders for data, notes, media, footage and renders. Its own cleanup deletes files under the media folders, behind path checks. Inferred: the paths work by convention, and the owner's picture of a primary path plus others fits it in spirit.

**Technology (read).**

- No npm dependencies: a Node server, plain JavaScript modules and CSS, and one bundled media library. No React, Vite, TypeScript or build step.
- The interface sends actions with `POST /api/studio/<action>`. State changes are made by pure functions and files are written atomically.
- The interface checks the server every 5 seconds. A tab reloads itself when interface files change, based on a list kept by hand.
- Events are appended to a log for the agent.
- There is no `AGENTS.md` or `CLAUDE.md`. A README of about 77 KB serves as the agent's manual.
- About 6,600 lines of interface JavaScript in 30 files plus CSS and HTML, and 4,900 lines of server in 23 files. One interface file is about 1,700 lines, a weak spot.
- About 340 tests in 46 files using `node --test`: state logic, helpers and API routes on a temporary server, no browser tests.

**How it was built (read).** 129 commits in about a week, up to 43 in a day, all co-authored by Claude, committed directly with no pull requests. The pattern was a mockup, approval, the build, then documentation and quick fixes. Some features were built and removed, others reworked several times in a day.

- Worked: pure state functions with tests, specific commit messages, and mockups kept as the specification.
- Caused trouble: a test server wrote into real notes, a stale browser tab submitted with old code, a broken template string blanked a page, and a wrong camera clock misdated footage.

## A suggested shape

Suggested after reading the reference studio, and untested.

- A project has one primary folder, extra folders each marked read or write, and its conversations.
- The studio lives in a `studio/` folder inside the primary one, with its screens, a short list of actions and an `AGENTS.md`.
- Workstation provides, once for all studios, the server, event log, state saving, waking the agent and serving files from the project's folders. A new studio is then mostly screens.
- Heavy work such as `ffmpeg` runs as scripts the agent runs.
- For video: the primary folder holds the studio, notes and edit scripts, with a footage folder to read and a renders folder to write.

Adding a folder only tells the agent where to work. It restricts nothing until sandboxing exists, which is paused.

An earlier suggestion gave each studio its own small server, a store of state changes written as pure functions, tests on scratch data and a data folder ignored by git, described in a manifest (name, start command, port, paths with access, actions marked agent or human). The shape above moves the server into Workstation.

**Worth copying from the reference:** one writer for state, a derived "waiting on you" list, the split between agent and human actions, tests on scratch data and path guards.

**Not to copy:** its subject-specific logic and characters, its drive paths and its launch setup.

**To fix:** it tells a human from an agent by a request header that any local process can send. Workstation should enforce that distinction, and each folder's access level, itself rather than trusting the studio.

## Interface technology

**Decided by the owner (2026-12-08):** Vite, React and TypeScript from the start, so a studio begins well and strong. Studios are meant to work somewhat like plug-ins or extensions, and following good practice should not hurt. The owner asked whether one could start plain and be refactored later, and prefers not to.

**What was weighed:**

- Plain JavaScript with no build step: edit and refresh, nothing in between to break. It costs weak type checking and hand-built page elements.
- React and TypeScript: instant preview, errors caught before a blank page, and small components the agent can edit one at a time. The reference studio's largest screen file reached about 1,700 lines, the risk without types or components.
- Its costs: installs, dependency upkeep, a development server or build per studio (which matters for sleep and resource use), more moving parts, and third-party code inside a studio the agent edits.

**Suggested:** refactoring from plain JavaScript later is possible but means rewriting the screens, so starting this way is reasonable if Workstation owns the install and preview. Begin with one screen and few libraries, keep components small, keep the studio in git, and keep the last working version running if a change breaks.

## What the host would provide

Suggested: the event log and routing of actions to the agent, the project orchestrator and conversations, wake and sleep, approvals, notifications, and loading and reloading studios. See [Studio events and conversations](studio-events-and-conversations.md) and [Studio life cycle and sleep](studio-life-cycle-and-sleep.md).

## What follows

Suggested.

- The agent needs a safe way to change a studio: a preview, quick reload, a way to roll back, and the studio kept in git.
- A studio that changes itself runs new code with whatever access studios have. That ties into [Sandboxing and permissions](sandboxing-and-permissions.md), which is paused.
- Sharing is sharing a folder or repository, with personal data kept apart from the code.

## Still open

Suggested defaults are in brackets.

- Does a change by the agent get a preview before it replaces the studio in use? (Yes, with apply or undo.)
- May a studio have its own dependencies, or should it stay at none?
- Are data formats kept stable, or migrated, when the studio's code changes?
- How does a studio's interface talk to the backend?
- Which real studio comes first? (Video review.)

**Deferred** until the video studio is built:

- What may the agent do in extra folders, and should Workstation enforce it? The earlier suggestion was read only, writing allowed folder by folder, and asking before deleting originals.
