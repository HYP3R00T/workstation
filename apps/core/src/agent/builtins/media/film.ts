// `make_video`: the person sees what it is and what it costs, and says yes; then the engine makes it while the call
// sleeps, which it also does over a restart. Which engine is the owner's choice, in Preferences, Models & providers.
import { randomUUID } from "node:crypto";
import { messageOf } from "../../../base/shared/errors.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  defineTool,
  type ToolExecutionApi,
} from "../../../models/engine/durable.ts";
import { num, obj, opt, str } from "../../../models/engine/schema.ts";
import type { Film, Filming } from "../../../models/media/engine.ts";
import { endingOf } from "../../../models/media/engine.ts";
import type { By, Media } from "../../../models/media/media.ts";
import { askPerson, WAITING } from "../agree.ts";
import { mediaTools } from "../lent.ts";
import { refusal, usageOf } from "./answers.ts";

/** How often it is looked at. */
export const filmPace = { ms: 5000 };
/** Looks in a row that may fail, as when the network is away, before it is given up. */
const MOST_MISSES = 60;
const MOST_MS = 2 * 60 * 60_000;

type Quote = { engine: string; name: string; price?: number };
type Job = { id: string; since: number };

const dollars = (price: number): string =>
  `$${price.toFixed(price > 0 && price < 0.05 ? 3 : 2)}`;

const costOf = ({ price }: Quote): string =>
  price === undefined
    ? "at a price nobody here knows"
    : price === 0
      ? "for free"
      : `for about ${dollars(price)}`;

/** Counts it once, however often this runs again. */
async function paid(
  media: Media,
  cost: number,
  by: By,
  api: ToolExecutionApi,
  context: Context,
): Promise<void> {
  if ((await api.memo<true>("paid", context)) !== undefined) return;
  await api.memo("paid", true, context);
  media.filmPaid(cost, by);
}

async function pictureFor(
  path: string | undefined,
  { env }: ToolExecutionApi,
  context: Context,
): Promise<Pick<Film, "from">> {
  if (path === undefined) return {};
  const type = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
  }[/\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? ""];
  if (type === undefined)
    throw new Error(`${path} is not a PNG, JPEG or WebP picture.`);
  const read = await env?.readBinaryFile(path, context);
  if (read?.ok !== true) throw new Error(`Could not read ${path}.`);
  return { from: { type, data: read.value } };
}

const running = async (api: ToolExecutionApi, context: Context) => ({
  quote: await api.memo<Quote>("quote", context),
  job: await api.memo<Job>("job", context),
});

type Wanted = Omit<Film, "from"> & { from: string | undefined };
type Answer = ReturnType<typeof refusal> | typeof WAITING;

/** Has the engine start, once the person agreed to the price; or what the call answers meanwhile. */
async function agreed(
  { from, ...asked }: Wanted,
  media: Media,
  known: Quote | undefined,
  api: ToolExecutionApi,
  context: Context,
): Promise<{ quote: Quote; job: Job } | { answer: Answer }> {
  const no = (why: string) => ({ answer: refusal(why) });
  const by = { conversation: Number(api.conversationId) };
  let quote = known;
  if ((await api.memo<string>("key", context)) !== undefined)
    return no(
      `Workstation stopped just as ${quote?.name ?? "the engine"} was asked. The video may have been made and paid there. Ask the person before you try again.`,
    );
  const film: Film = {
    ...asked,
    ...(await pictureFor(from, api, context)),
  };
  quote ??= await api.memo<Quote>(
    "quote",
    await media.quote(film, by),
    context,
  );
  const said = await askPerson(
    {
      title: `Make a video ${costOf(quote)}?`,
      message: [
        `${[quote.name, asked.seconds === undefined ? undefined : `${asked.seconds} seconds`, asked.shape, asked.size, from === undefined ? undefined : `from ${from}`].filter(Boolean).join(", ")}`,
        asked.prompt,
      ].join("\n\n"),
      kind: "confirm",
      cardOnly: true,
    },
    "a conversation of their own",
    api,
    context,
  );
  if (said.kind === "wait") return { answer: WAITING };
  if (said.kind === "no") return no(said.why);
  const key = await api.memo<string>("key", randomUUID(), context);
  const job = await api.memo<Job>(
    "job",
    {
      id: await media.startFilm(quote.engine, film, key),
      since: api.now(),
    },
    context,
  );
  return { quote, job };
}

type Making = { quote: Quote; job: Job; to: string };

/** Looks how far it is: sleeps on, or saves the video. */
async function looked(
  { quote, job, to }: Making,
  media: Media,
  env: NonNullable<ToolExecutionApi["env"]>,
  api: ToolExecutionApi,
  context: Context,
) {
  const by = { conversation: Number(api.conversationId) };
  const { misses = 0 } = (api.checkpoint ?? {}) as { misses?: number };
  let now: Filming;
  let missed = 0;
  try {
    now = await media.lookFilm(quote.engine, job.id);
  } catch (error) {
    missed = misses + 1;
    if (missed > MOST_MISSES)
      return refusal(
        `${messageOf(error)} It may still be made there, as job ${job.id}.`,
      );
    now = { state: "working" };
  }
  if (now.state === "working") {
    if (api.now() - job.since > MOST_MS)
      return refusal(
        `${quote.name} is not done after two hours, and may still make it, as job ${job.id}.`,
      );
    api.output(
      `${quote.name} is making it${now.share === undefined ? "" : `: ${Math.round(now.share * 100)}%`}\n`,
    );
    return {
      kind: "sleep" as const,
      until: api.now() + filmPace.ms,
      checkpoint: { misses: missed },
    };
  }
  const cost = now.cost ?? (now.state === "done" ? (quote.price ?? 0) : 0);
  await paid(media, cost, by, api, context);
  if (now.state === "failed")
    return {
      ...refusal(`${quote.name} made no video: ${now.why}`),
      ...usageOf(cost),
    };
  const path = `${to.replace(/\.(mp4|webm|mov|mkv)$/i, "")}.${endingOf(now.film.type)}`;
  const wrote = await env.writeFile(path, now.film.data, context);
  return wrote.ok
    ? {
        output: [
          {
            type: "text" as const,
            text: `Saved ${path}, made by ${quote.name}${cost > 0 ? ` for ${dollars(cost)}` : ""}.`,
          },
        ],
        ...usageOf(cost),
      }
    : {
        ...refusal(`Could not save ${path}: ${wrote.error.message}`),
        ...usageOf(cost),
      };
}

export const makeVideo = defineTool({
  name: "make_video",
  deferred: true,
  description:
    "Make a short video clip from a description, or from a picture it begins with, and save it as a file. The person sees the cost and says yes first. It takes minutes. One clip is one shot: describe what is seen, how the camera moves, and what is heard. For anything made of text, charts or existing footage, write it in code or with ffmpeg instead.",
  parameters: obj({
    prompt: str({ minLength: 1, maxLength: 5000 }),
    to: str({
      description:
        "Where to save it, such as clips/harbour.mp4. Its ending becomes that of the video made.",
      minLength: 1,
    }),
    seconds: opt(num({ minimum: 1, maximum: 120 })),
    shape: opt(
      str({ description: "Such as 16:9 or 9:16.", pattern: "^\\d+:\\d+$" }),
    ),
    size: opt(
      str({ description: "Such as 720p. Bigger costs more.", maxLength: 20 }),
    ),
    from: opt(str({ description: "A picture it begins with." })),
  }),
  subject: ({ to }) => ({ path: to }),
  // What it started is kept, so another run goes on with that.
  replay: "safe",
  execute: async ({ to, from, ...asked }, api, context) => {
    const { env } = api;
    const { media } = mediaTools;
    if (env === undefined || media === undefined)
      return refusal("There is no folder to work in.");
    let { quote, job } = await running(api, context);
    try {
      if (job === undefined) {
        const started = await agreed(
          { ...asked, from },
          media,
          quote,
          api,
          context,
        );
        if ("answer" in started) return started.answer;
        ({ quote, job } = started);
      }
      if (quote === undefined) return refusal("What it was asked is gone.");
      return await looked({ quote, job, to }, media, env, api, context);
    } catch (error) {
      return refusal(messageOf(error));
    }
  },
  // The person stopped it: what is paid all the same still counts.
  cancel: async (_args, api, context) => {
    const { media } = mediaTools;
    const { quote, job } = await running(api, context);
    if (media === undefined || quote === undefined || job === undefined) return;
    const free = await media.stopFilm(quote.engine, job.id).catch(() => false);
    // No result says it, so Usage hears it here.
    if (!free) await paid(media, quote.price ?? 0, undefined, api, context);
  },
});
