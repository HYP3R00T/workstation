// PDF, Office and OpenDocument files as text, for the `read` tool and for pages read from the web.
import { Worker } from "node:worker_threads";
import { OFFICE } from "./office.ts";

const MOST_BYTES = 50 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const MEMORY_MB = 512;

const TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/vnd.oasis.opendocument.presentation": "odp",
};

/** Which kind of document this is, by its media type or its name; undefined for any other file. */
export function documentKind(name: string, type = ""): string | undefined {
  const known = TYPES[type.split(";")[0]?.trim().toLowerCase() ?? ""];
  if (known !== undefined) return known;
  const extension = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  return extension === "pdf" || OFFICE.includes(extension)
    ? extension
    : undefined;
}

/** The document's text; throws in plain words when it has none or cannot be read. */
export async function documentText(
  kind: string,
  bytes: Uint8Array,
  signal?: AbortSignal,
): Promise<string> {
  if (bytes.byteLength > MOST_BYTES)
    throw new Error("The file is over 50 MB, too large to read.");
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    workerData: { kind, bytes },
    resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
    stdout: true,
    stderr: true,
  });
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const limit = setTimeout(
    () => reject(new Error("The file took longer than a minute to read.")),
    TIMEOUT_MS,
  );
  const stop = () => reject(new Error("Stopped."));
  signal?.addEventListener("abort", stop, { once: true });
  worker.once("message", (said: { text: string } | { problem: string }) =>
    "text" in said ? resolve(said.text) : reject(new Error(said.problem)),
  );
  worker.once("error", (error) => reject(error));
  worker.once("exit", () => reject(new Error("The file could not be read.")));
  try {
    const text = await promise;
    if (text === "")
      throw new Error(
        kind === "pdf"
          ? "The PDF has no text, only pictures of pages: it is probably a scan."
          : "The file has no text.",
      );
    return text;
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener("abort", stop);
    void worker.terminate();
  }
}
