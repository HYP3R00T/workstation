# Video studio data and cleanup

What the video studio keeps while a video is being edited, and what cleanup removes.

> **Note, 2026-12-09:** see [Memory approach](memory-approach.md). If we keep our own copy of conversations, independent of any vendor, then "are conversations removed by cleanup?" in the last section needs an answer: the studio's cleanup of intermediate files should probably not touch the conversation log, which is host-owned and searched. This also makes the "project-owned versus host-owned" split questionable for conversations: they would be kept by the host, not with the project. Not decided.

## What the owner decided

Decided 2026-12-09.

- Cleanup is not a general studio mechanism. What it means differs from studio to studio, and this is only about the video studio.
- You give the studio a folder of raw footage. Processing it (editing, colour grading and so on) may create temporary files that take up space.
- When asked, the studio deletes the intermediate files it created, such as renders, colour-grading temporaries and old versions.
- The original footage and the final output are kept. You move finals to other storage yourself.

Said earlier and still wanted: while a video is being worked on, the studio keeps track of what was changed and removed, so a change you don't like can be reworked. One video is edited at a time, in [one video studio](what-is-a-studio.md), and storage is limited.

**What changed:** on 2026-12-08 this was described as deleting a project's data once the video was done, including its logs, and was written up as if it applied to any project. It is now the video studio's own cleanup of intermediate files.

## Suggested

Not agreed.

- Each video is a work item with its own data folder, so cleaning one leaves the studio and other videos alone.
- Cleanup is something you ask for and confirm, never automatic, and shows what will go and how much space it frees.
- Keep a short record of what was published.

## Left for when the video studio is built

- Where the data and media live on disk. See [What is a studio?](what-is-a-studio.md).
- Is raw footage used where it is, or copied in? What happens if it is moved?
- Are logs, edit history and conversations removed by cleanup, or kept as a small record?
