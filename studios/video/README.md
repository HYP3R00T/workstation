# Video studio

Review a video with notes pinned to moments; an agent makes the next version from them.

## Use

1. In Preferences, Studios, add this repository's `studios` folder, then switch on Video studio. Core makes it a project named Video studio.
2. In that project's settings, add the folder that holds your videos. The screens can play only files in the project's folders.
3. In Studios, open Videos and add a video by its path.
4. Pause where something should change and write a note; Enter saves it at that moment.
5. Send the notes. The agent works in a conversation for that version, writes the next version to a `renders` folder beside the original, adds it, and marks each note it answered done with a reply. The new version opens for review.
6. Finish a video when it is right: the original and the last version stay, and the versions between are deleted.

The agent edits with `ffmpeg` in the shell, so `ffmpeg` and `ffprobe` must be installed.

## Parts

- `core/state.ts`: the library (videos, versions, notes) as pure functions, tested in `core/state.test.ts`.
- `core/index.ts`: the routes the screens call, and the agent's tools `video_list_videos`, `video_notes`, `video_add_version` and `video_resolve_note`.
- `web/index.tsx`: the Videos screen (library and review), and the chat card for `video_add_version`.

A studio runs with Core's access; it is not sandboxed.
