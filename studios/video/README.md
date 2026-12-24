# Video studio

Review a video with notes pinned to moments, cut it on a timeline, and have an agent make the next version.

## Use

1. In Preferences, Studios, switch on Video studio and agree to what it asks. Workstation makes it a project named Video studio.
2. In that project's settings, add the folder that holds your videos. The studio sees only the project's folders.
3. In Studios, open Videos and add a video by its path.
4. Pause where something should change and write a note; Enter saves it at that moment.
5. Send the notes. The agent works in a conversation for that version, writes the next version to a `renders` folder beside the original, adds it, and marks each note it answered done with a reply. The new version opens for review.
6. Or cut it yourself with the scissors: split where it plays, take pieces out, shorten them at their ends, and drag them into another order. The player skips what is left out. Make the version when it is right; it shows in Activity with Stop. An agent can set the same cut.
7. Finish a video when it is right: the original and the last version stay, and the versions between are deleted.

`ffmpeg` and `ffprobe` must be installed.

## Parts

- `core/state.ts`: the library (videos, versions, notes, the cut) as pure functions, tested in `core/state.test.ts`.
- `core/cut.ts`: the pieces of a cut and the `ffmpeg` command for them, tested in `core/cut.test.ts`.
- `core/index.ts`: the routes the screens call, the render job, and the tools. The agent has all of them; `add_note`, `cut` and `render` are the person's too.
- `web/index.tsx`: the Videos screen's library and the chat card for `video_add_version`. `web/Review.tsx` and `web/Cut.tsx` are one video's review, made of the parts `player` and `timeline`.
