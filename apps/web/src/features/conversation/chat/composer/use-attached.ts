// The pictures and files that go with a message box's draft: read back when the box shows, and added within limits.
import { useEffect, useMemo, useState } from "react";
import { heldFile, readFiles } from "@/state/drafts/draft-files.ts";
import {
  addToMessage,
  changeMessage,
  type MessageDraft,
  messageDraft,
} from "@/state/drafts/message-drafts.ts";
import {
  type Attached,
  type AttachedFile,
  IMAGE_TYPES,
  MAX_ATTACHED,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  readFile,
  readImage,
} from "./composer-images.ts";

export function useAttached(
  place: string,
  { images, files: others }: MessageDraft,
  setProblem: (problem: string | undefined) => void,
  focus: () => void = () => {},
) {
  const [readings, setReadings] = useState(0);
  const missing = [...images, ...others]
    .map(({ id }) => id)
    .filter((id) => heldFile(id) === undefined)
    .join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `setProblem` sets a state
  useEffect(() => {
    if (missing === "") return;
    let current = true;
    void readFiles(missing.split(" ")).then((gone) => {
      if (!current) return;
      setReadings((count) => count + 1);
      if (gone.length === 0) return;
      const there = ({ id }: { id: string }) => !gone.includes(id);
      changeMessage(place, (now) => ({
        images: now.images.filter(there),
        files: now.files.filter(there),
      }));
      setProblem("The browser did not keep an attached file. Add it again.");
    });
    return () => {
      current = false;
    };
  }, [missing, place]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `readings` says that more was read
  const attached = useMemo<Attached[]>(
    () =>
      images.flatMap(({ id, mimeType }) => {
        const data = heldFile(id);
        return data === undefined
          ? []
          : [{ id, mimeType, data, url: `data:${mimeType};base64,${data}` }];
      }),
    [images, readings],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `readings` says that more was read
  const files = useMemo<AttachedFile[]>(
    () =>
      others.flatMap(({ id, name, size }) => {
        const data = heldFile(id);
        return data === undefined ? [] : [{ id, name, size, data }];
      }),
    [others, readings],
  );
  /** Adds files to the message: pictures for the model to see, the rest as copies it can read. */
  const attach = async (chosen: Iterable<File>) => {
    const all = [...chosen];
    const pictures = all.filter((file) => IMAGE_TYPES.has(file.type));
    const rest = all.filter((file) => !IMAGE_TYPES.has(file.type));
    const now = messageDraft(place);
    const size = [...now.files, ...rest].reduce(
      (sum, file) => sum + file.size,
      0,
    );
    if (pictures.some((file) => file.size > MAX_IMAGE_BYTES))
      return setProblem("Images must be under 15 MB.");
    if (size > MAX_FILE_BYTES)
      return setProblem("Files must be under 40 MB together.");
    if (
      now.images.length + pictures.length > MAX_ATTACHED ||
      now.files.length + rest.length > MAX_ATTACHED
    )
      return setProblem(`At most ${MAX_ATTACHED} at once.`);
    try {
      await addToMessage(
        place,
        await Promise.all(pictures.map(readImage)),
        await Promise.all(rest.map(readFile)),
      );
      setProblem(undefined);
    } catch {
      setProblem("That could not be read. A folder cannot be attached.");
    }
    focus();
  };
  const remove = (id: string) =>
    changeMessage(place, (now) => ({
      images: now.images.filter((image) => image.id !== id),
      files: now.files.filter((file) => file.id !== id),
    }));
  return {
    attached,
    files,
    holds: images.length + others.length > 0,
    /** Some are still being read: a message sent now would go without them. */
    reading: missing !== "",
    attach,
    remove,
  };
}
