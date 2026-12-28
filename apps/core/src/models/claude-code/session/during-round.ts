// What is said to Claude Code at the end of a round of steps: what the person wrote since.
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathFor } from "../../engine/fenced-env.ts";
import { written } from "./notes.ts";
import { blocksOf, type Input } from "./request.ts";

/** A picture cannot go along, so its file is named. */
export async function duringRound(
  fresh: Input[],
  where: { folder: string; conversation: number },
): Promise<string> {
  const said = [];
  for (const input of fresh) {
    if (input.role !== "user") continue;
    for (const block of blocksOf(input)) {
      if (block.type === "text") {
        said.push(block.text);
        continue;
      }
      const kind = block.source.media_type.split("/")[1] ?? "png";
      const name = join("/tmp", `picture-${randomUUID()}.${kind}`);
      const { at } = pathFor(name, where);
      await writeFile(at, Buffer.from(block.source.data, "base64"), {
        mode: 0o600,
      });
      said.push(`[A picture they sent: read ${at}]`);
    }
  }
  return said.length === 0 ? "" : written(said.join("\n"));
}
