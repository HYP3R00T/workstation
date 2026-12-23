// `workstation preview`: tries a change to Workstation beside the one that runs, which makes it and serves it
// (previews/previews.ts).
import { resolve } from "node:path";
import type {
  Preview,
  PreviewLink,
  PreviewList,
  StartPreview,
} from "@workstation/protocol";
import { type CoreClient, connect } from "../lifecycle/client.ts";

const asked = async <T>(
  core: CoreClient,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> => {
  const answer = await core.request<T & { error?: string }>(method, path, body);
  if (answer.status >= 400)
    throw new Error(
      answer.body?.error ?? `Workstation answered ${answer.status}.`,
    );
  return answer.body;
};

const signedIn = async <T>(work: (core: CoreClient) => Promise<T>) => {
  const core = await connect();
  try {
    return await work(core);
  } finally {
    await core.close();
  }
};

/** Makes a preview of `folder`, or of where Workstation is developed, and gives the link that opens it once. */
export const makePreview = (
  folder: string | undefined,
  kind: Preview["kind"],
): Promise<string> =>
  signedIn(async (core) => {
    const from =
      folder === undefined
        ? (await asked<PreviewList>(core, "GET", "/api/previews")).folders[0]
        : resolve(folder);
    if (from === undefined)
      throw new Error("Say which folder: workstation preview <folder>");
    let made = await asked<Preview>(core, "POST", "/api/previews", {
      folder: from,
      kind,
    } satisfies StartPreview);
    while (made.state === "making") {
      await new Promise((done) => setTimeout(done, 500));
      made = await asked<Preview>(core, "GET", `/api/previews/${made.id}`);
    }
    if (made.state === "failed")
      throw new Error(made.problem ?? "The preview could not be made.");
    return (
      await asked<PreviewLink>(core, "POST", `/api/previews/${made.id}/open`)
    ).url;
  });

/** Ends every preview; how many there were. */
export const endPreviews = (): Promise<number> =>
  signedIn(async (core) => {
    const { previews } = await asked<PreviewList>(core, "GET", "/api/previews");
    for (const { id } of previews)
      await asked(core, "DELETE", `/api/previews/${id}`);
    return previews.length;
  });
