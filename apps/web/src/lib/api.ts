// Calling Core's HTTP API from the page.

/** Calls Core; resolves undefined when it worked, or the message to show when it did not. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<string | undefined> {
  const response = await fetch(path, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  }).catch(() => undefined);
  if (response === undefined) return "Core did not answer. Is it running?";
  if (response.ok) return undefined;
  const error = (await response.json().catch(() => undefined)) as
    | { error?: string }
    | undefined;
  return error?.error ?? `Core answered ${response.status}.`;
}
