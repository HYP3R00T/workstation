// What studios share: one names what it offers in its studio.json, another what it uses, which the person agrees to
// with the rest it asks for (asks.ts). Every call goes through Core, so neither reaches the other's files.
import { setTimeout as delay } from "node:timers/promises";
import type { StudioUse } from "@workstation/studio-api";
import type { Studio } from "../studio.ts";

/** How long one waits for another's answer. */
const ANSWER_MS = 30_000;

type Studios = ReadonlyMap<string, Studio>;

/** Asks a studio for what it offers, for the one called `by`. */
export async function askOther(
  studios: Studios,
  by: string,
  { studio, offer, change = false }: StudioUse,
  args: unknown,
): Promise<unknown> {
  const other = studios.get(studio);
  if (other === undefined) throw new Error(`There is no studio ${studio}.`);
  const { name, offers = [] } = other.manifest;
  if (!other.enabled) throw new Error(`${name} is switched off.`);
  const found = offers.find((item) => item.name === offer);
  if (found === undefined)
    throw new Error(
      `${name} does not offer ${offer}. It offers ${offers.map((item) => item.name).join(", ") || "nothing"}.`,
    );
  if (found.change === true && !change)
    throw new Error(
      `${offer} changes ${name}: ask for it with "change": true in studio.json.`,
    );
  const late = new AbortController();
  try {
    return await Promise.race([
      other.core.offer({ name: offer, args, by }),
      delay(ANSWER_MS, undefined, { signal: late.signal }).then(() => {
        throw new Error(`${name} did not answer in time.`);
      }),
    ]);
  } finally {
    late.abort();
  }
}

/** Tells the others that the data of one changed; each hears it when it uses that one. */
export function tellUsers(studios: Studios, id: string): void {
  for (const { core } of studios.values()) core.otherChanged(id);
}
