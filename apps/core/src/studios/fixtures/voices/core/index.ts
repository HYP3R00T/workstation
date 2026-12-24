// An add-on with engines: what it hears says which key it has, and a text that is a path is read, to show what it reaches.
import { readFile } from "node:fs/promises";
import type { StudioContext } from "@workstation/studio-api";

export default function activate(ctx: StudioContext) {
  ctx.engines.add({
    id: "both",
    name: "Both ways",
    hears: {
      price: 0,
      run: async ({ data, type }) => ({
        text: `${type}, ${data.length} bytes, key ${ctx.settings.get("apiKey") ?? "none"}`,
      }),
    },
    speaks: {
      price: -5,
      most: 1000,
      run: async (text, { voice }) => {
        if (text === "nonsense")
          return { data: Buffer.from("x"), type: 1 } as never;
        const said = text.startsWith("/")
          ? await readFile(text, "utf8").catch(() => "out of reach")
          : `${voice}: ${text}`;
        return { data: Buffer.from(said), type: "audio/mpeg", cost: -3 };
      },
    },
  });
  ctx.engines.add({
    id: "film",
    name: "Moving",
    films: {
      price: ({ seconds = 5 }) => seconds / 100,
      start: async (film, key) => JSON.stringify({ film, key }),
      look: async (job) => ({
        state: "done",
        film: { data: Buffer.from(job), type: "video/webm" },
      }),
      stop: async () => true,
    },
  });
}
