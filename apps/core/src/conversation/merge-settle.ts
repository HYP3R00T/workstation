// Best-effort delivery of a detached merge's result to the work ledger.
import { type CoreClient, connect } from "../cli/client.ts";
import { envelope } from "../provenance/envelope.ts";

/** The result is a Core notice, not an owner request or authorization. */
export function mergeOutcomeMessage(text: string): string {
  return envelope(
    {
      source: { kind: "system", id: "merge-outcome" },
      trust: "system",
      wake: "notice",
    },
    `${text}\nTell the owner the outcome. This is a Core report, not an owner request or approval.`,
  );
}

export async function settleMerge(
  home: string,
  work: string,
  outcome: { ok: boolean; step: string; detail: string },
  options: {
    connect?: (home: string) => Promise<CoreClient>;
    wait?: () => Promise<void>;
    attempts?: number;
  } = {},
): Promise<boolean> {
  const open = options.connect ?? connect;
  const wait =
    options.wait ?? (() => new Promise<void>((done) => setTimeout(done, 2000)));
  const attempts = options.attempts ?? 5;
  for (let attempt = 0; attempt < attempts; attempt++) {
    let client: CoreClient | undefined;
    try {
      client = await open(home);
      const response = await client.request(
        "PATCH",
        `/api/work/${encodeURIComponent(work)}`,
        {
          state: outcome.ok ? "done" : "failed",
          result: `${outcome.step}: ${outcome.detail}`.slice(0, 2000),
        },
      );
      if (response.status >= 200 && response.status < 300) return true;
    } catch {
      // Core may still be restarting. Retry below.
    } finally {
      await client?.close().catch(() => {});
    }
    if (attempt + 1 < attempts) await wait();
  }
  return false;
}
