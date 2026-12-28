// One document read in a thread of its own: a damaged or hostile file can only end this thread, not Core.
import { parentPort, workerData } from "node:worker_threads";
import { officeText } from "./office.ts";

const { kind, bytes } = workerData as { kind: string; bytes: Uint8Array };

/** The PDF reader is loaded only here, when a PDF is read. */
async function pdfText(): Promise<string> {
  const { extractText } = await import("unpdf");
  const { text } = await extractText(new Uint8Array(bytes), {
    mergePages: false,
  });
  if (text.every((page) => page.trim() === "")) return "";
  return text
    .map((page, index) => `# Page ${index + 1}\n\n${page.trim()}`)
    .join("\n\n");
}

try {
  parentPort?.postMessage({
    text: kind === "pdf" ? await pdfText() : officeText(kind, bytes),
  });
} catch (error) {
  parentPort?.postMessage({
    problem: error instanceof Error ? error.message : String(error),
  });
}
