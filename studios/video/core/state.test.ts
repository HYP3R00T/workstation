// The library's rules, on plain data.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addNote,
  addVersion,
  addVideo,
  cutOf,
  EMPTY,
  finish,
  openNotes,
  requestText,
  setCut,
  setNote,
  slug,
} from "./state.ts";

test("ids come from titles and stay unique", () => {
  assert.equal(slug("My Trip to Goa!", []), "my-trip-to-goa");
  assert.equal(slug("My trip to goa", ["my-trip-to-goa"]), "my-trip-to-goa-2");
  assert.equal(slug("!!!", []), "video");
});

test("a video's versions, notes and finish keep the original and the final one", () => {
  let { library } = addVideo(EMPTY, { title: "Talk", path: "/m/talk.mp4" }, 1);
  assert.throws(
    () => addVideo(library, { title: "Again", path: "/m/talk.mp4" }, 2),
    /already/,
  );
  ({ library } = addNote(
    library,
    { video: "talk", version: 1, at: 12.34, text: "cut the cough" },
    "n1",
    3,
  ));
  ({ library } = addNote(
    library,
    { video: "talk", version: 1, at: 3, text: "louder intro" },
    "n2",
    4,
  ));
  assert.deepEqual(
    library.videos[0]?.notes.map((note) => [note.id, note.at]),
    [
      ["n2", 3],
      ["n1", 12.3],
    ],
  );
  assert.throws(
    () =>
      addNote(
        library,
        { video: "talk", version: 9, at: 1, text: "x" },
        "n3",
        5,
      ),
    /no version 9/,
  );
  const asked = requestText(library.videos[0] as never);
  assert.match(asked, /Make version 2 of "Talk"/);
  assert.match(asked, /v1 at 0:12\.3 \[n1\]: cut the cough/);
  assert.match(asked, /Write the new version to \/m\/renders\/talk-v2\.mp4/);
  ({ library } = addVersion(
    library,
    {
      video: "talk",
      path: "/m/renders/talk-2.mp4",
      summary: "cut",
      by: "agent",
    },
    6,
  ));
  ({ library } = setNote(library, {
    video: "talk",
    note: "n1",
    status: "done",
    reply: "removed 12-13s",
  }));
  assert.deepEqual(
    openNotes(library.videos[0] as never).map((note) => note.id),
    ["n2"],
  );
  ({ library } = addVersion(
    library,
    { video: "talk", path: "/m/renders/talk-3.mp4", by: "agent" },
    7,
  ));
  const done = finish(library, "talk");
  assert.deepEqual(
    done.removed.map((version) => version.path),
    ["/m/renders/talk-2.mp4"],
  );
  const video = done.library.videos[0];
  assert.equal(video?.status, "done");
  assert.deepEqual(
    video?.versions.map((version) => version.n),
    [1, 3],
  );
  assert.throws(
    () =>
      addVersion(
        done.library,
        { video: "talk", path: "/m/x.mp4", by: "agent" },
        8,
      ),
    /finished/,
  );
});

test("a cut belongs to the last version, and is gone with the next", () => {
  let { library } = addVideo(
    EMPTY,
    { title: "Talk", path: "/m/talk.mp4", duration: 10 },
    1,
  );
  const made = setCut(library, "talk", [{ from: 2, to: 99 }]);
  assert.deepEqual(cutOf(made.video), [{ from: 2, to: 10 }]);
  ({ library } = addVersion(
    made.library,
    { video: "talk", path: "/m/2.mp4", by: "owner" },
    2,
  ));
  assert.equal(cutOf(library.videos[0] as never), undefined);
  assert.throws(
    () => setCut(library, "talk", [{ from: 0, to: 1 }]),
    /length is not known/,
  );
});
