// The engines a studio brings, inside its own process: Core calls them by name, and files cross as base64.
import type { StudioEngine, StudioSound } from "@workstation/studio-api";
import type { EngineCall, EngineInfo, WireFile } from "../process/wire.ts";

const packed = ({ data, type }: StudioSound): WireFile => ({
  base64: Buffer.from(data).toString("base64"),
  type,
});
const unpacked = ({ base64, type }: WireFile): StudioSound => ({
  data: new Uint8Array(Buffer.from(base64, "base64")),
  type,
});
const film = ({
  from,
  ...rest
}: Extract<EngineCall, { do: "price" }>["film"]) => ({
  ...rest,
  ...(from === undefined ? {} : { from: unpacked(from) }),
});

export class OwnEngines {
  readonly #all = new Map<string, StudioEngine>();

  add(engine: StudioEngine): void {
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(engine.id))
      throw new Error("An engine's id is lowercase letters, digits and -.");
    this.#all.set(engine.id, engine);
  }

  infos(): EngineInfo[] {
    return [...this.#all.values()].map(
      ({ id, name, hears, speaks, films }) => ({
        id,
        name,
        ...(hears && { hears: priced(hears) }),
        ...(speaks && {
          speaks: {
            ...priced(speaks),
            ...(speaks.most === undefined ? {} : { most: speaks.most }),
          },
        }),
        ...(films && { films: { stops: films.stop !== undefined } }),
      }),
    );
  }

  async run(call: EngineCall, signal: AbortSignal): Promise<unknown> {
    const { hears, speaks, films } = this.#all.get(call.engine) ?? {};
    switch (call.do) {
      case "hear":
        return hears?.run(unpacked(call.sound), {
          language: call.language,
          signal,
        });
      case "speak": {
        const said = await speaks?.run(call.text, {
          voice: call.voice,
          signal,
        });
        return said && { ...packed(said), cost: said.cost };
      }
      case "price":
        return films?.price(film(call.film));
      case "start":
        return films?.start(film(call.film), call.key);
      case "look": {
        const now = await films?.look(call.job);
        return now?.state === "done" ? { ...now, film: packed(now.film) } : now;
      }
      case "stop":
        return films?.stop?.(call.job);
    }
  }
}

const priced = ({ price }: { price?: number }) =>
  price === undefined ? {} : { price };
