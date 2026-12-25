// The pictures and files that wait in a message box. When one box takes another's place, as a studio's pill and its whole
// chat do, they go along.
import { useEffect, useState } from "react";
import { useHoldsFiles } from "@/state/typed.ts";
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

type Held = { attached: Attached[]; files: AttachedFile[] };

/** What the box on screen holds, and what one left for the next. */
let shown: Held | undefined;
let left: Held | undefined;

/** Leaves the pictures and files of the box on screen for the one that takes its place. */
export function handOverFiles(): void {
  left = shown;
}

export function useAttached(
  setProblem: (problem: string | undefined) => void,
  focus: () => void,
) {
  const [start] = useState(() => left);
  const [attached, setAttached] = useState<Attached[]>(start?.attached ?? []);
  const [files, setFiles] = useState<AttachedFile[]>(start?.files ?? []);
  const holds = attached.length + files.length > 0;
  useHoldsFiles(holds);
  useEffect(() => {
    left = undefined;
  }, []);
  useEffect(() => {
    const held = { attached, files };
    shown = held;
    return () => {
      if (shown === held) shown = undefined;
    };
  }, [attached, files]);
  /** Adds files to the message: pictures for the model to see, the rest as copies it can read. */
  const attach = async (chosen: Iterable<File>) => {
    const all = [...chosen];
    const pictures = all.filter((file) => IMAGE_TYPES.has(file.type));
    const others = all.filter((file) => !IMAGE_TYPES.has(file.type));
    const size = [...files, ...others].reduce(
      (sum, file) => sum + file.size,
      0,
    );
    if (pictures.some((file) => file.size > MAX_IMAGE_BYTES))
      return setProblem("Images must be under 15 MB.");
    if (size > MAX_FILE_BYTES)
      return setProblem("Files must be under 40 MB together.");
    if (
      attached.length + pictures.length > MAX_ATTACHED ||
      files.length + others.length > MAX_ATTACHED
    )
      return setProblem(`At most ${MAX_ATTACHED} at once.`);
    try {
      const [images, rest] = await Promise.all([
        Promise.all(pictures.map(readImage)),
        Promise.all(others.map(readFile)),
      ]);
      setAttached((current) => [...current, ...images]);
      setFiles((current) => [...current, ...rest]);
      setProblem(undefined);
    } catch {
      setProblem("That could not be read. A folder cannot be attached.");
    }
    focus();
  };
  return { attached, files, setAttached, setFiles, holds, attach };
}
