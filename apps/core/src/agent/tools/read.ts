// The `read` tool: Durable's own, which reads text and images, with PDF, Office and OpenDocument files as their text.
import {
  documentKind,
  documentText,
} from "../../computer/files/documents/document.ts";
import { defineTool } from "../../models/engine/durable.ts";
import {
  createReadTool,
  type ImageProcessor,
} from "../../models/engine/durable-tools.ts";

const MOST_LINES = 2000;
const MOST_CHARS = 50 * 1024;

export function readTool(images: ImageProcessor | undefined) {
  const base = createReadTool(images === undefined ? {} : { images });
  return defineTool({
    ...base,
    description: `${base.description} PDF, Word, PowerPoint, Excel and OpenDocument files are read as text.`,
    execute: async (args, api, context) => {
      const kind = documentKind(args.path);
      if (kind === undefined || api.env === undefined)
        return base.execute(args, api, context);
      const file = await api.env.readBinaryFile(args.path, context);
      // What is wrong with the path is Durable's to say, as for any file.
      if (!file.ok) return base.execute(args, api, context);
      const lines = (
        await documentText(kind, file.value, context.abortSignal)
      ).split("\n");
      const start = Math.max(0, Math.trunc(args.offset ?? 1) - 1);
      if (start >= lines.length)
        throw new Error(
          `Offset ${args.offset} is beyond the end of the file (${lines.length} lines of text)`,
        );
      const most = Math.min(Math.max(1, args.limit ?? MOST_LINES), MOST_LINES);
      const text: string[] = [];
      let size = 0;
      for (const line of lines.slice(start, start + most)) {
        size += line.length + 1;
        if (size > MOST_CHARS && text.length > 0) break;
        text.push(line.slice(0, MOST_CHARS));
      }
      const end = start + text.length;
      const output = text.join("\n");
      return {
        output: [{ type: "text", text: output }],
        structuredOutput: output,
        ...(start === 0 && end === lines.length
          ? {}
          : {
              diagnostics: [
                {
                  severity: "info" as const,
                  code: "truncated",
                  message: `Showing lines ${start + 1}-${end} of ${lines.length}.${end < lines.length ? ` Use offset=${end + 1} to continue.` : ""}`,
                },
              ],
            }),
      };
    },
  });
}
