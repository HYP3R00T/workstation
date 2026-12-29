// An engine at an address that speaks OpenAI's audio API: a server on this computer, such as llama-server, or a service.
import {
  type Engine,
  endingOf,
  refused,
  soundIn,
  soundType,
} from "./engine.ts";

type At = {
  /** Such as http://localhost:8080/v1. */
  address: string;
  key?: string | undefined;
  model?: string | undefined;
};

const authorization = (key: string | undefined): Record<string, string> =>
  key === undefined ? {} : { authorization: `Bearer ${key}` };

/** The address of the API, for a server named without its path. */
export function apiAddress(address: string): string {
  const url = new URL(address);
  if (url.pathname === "/") url.pathname = "/v1";
  return url.href.replace(/\/+$/, "");
}

export const serverHears = ({
  address,
  key,
  model,
}: At): NonNullable<Engine["hears"]>["run"] => {
  return async ({ data, type }, { language, signal }) => {
    const form = new FormData();
    form.set(
      "file",
      new Blob([Buffer.from(data)], { type }),
      `sound.${endingOf(type)}`,
    );
    // A server with one model takes any name, but not every one goes without.
    form.set("model", model ?? "default");
    form.set("response_format", "json");
    if (language !== undefined) form.set("language", language);
    const response = await fetch(`${address}/audio/transcriptions`, {
      method: "POST",
      headers: authorization(key),
      body: form,
      // A redirect could carry the key and the sound to another place.
      redirect: "error",
      signal,
    });
    if (!response.ok) return refused(response, key);
    const { text } = (await response.json()) as { text?: unknown };
    if (typeof text !== "string") throw new Error("It answered without text.");
    return { text: text.trim() };
  };
};

/** The most letters OpenAI's API takes at once. */
export const SERVER_MOST = 4000;

export const serverSpeaks = ({
  address,
  key,
  model,
}: At): NonNullable<Engine["speaks"]>["run"] => {
  return async (text, { voice, signal }) => {
    const response = await fetch(`${address}/audio/speech`, {
      method: "POST",
      headers: { "content-type": "application/json", ...authorization(key) },
      body: JSON.stringify({
        model: model ?? "default",
        input: text,
        voice: voice ?? "default",
        response_format: "wav",
      }),
      redirect: "error",
      signal,
    });
    if (!response.ok) return refused(response, key);
    const data = await soundIn(response);
    const type = soundType(data);
    if (type === undefined) throw new Error("It answered without sound.");
    return { data, type };
  };
};
