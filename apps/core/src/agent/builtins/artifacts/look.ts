// An artifact in a browser without a window: how it looks, for the agent, and as a PDF, for the person.
import { type Page, withPage } from "../../../computer/machine/chromium.ts";
import { troubleText, viewOf } from "../../../computer/machine/page-view.ts";
import { SIZES } from "../../../computer/machine/pages.ts";
import { inTurn, signIn } from "../studios/look.ts";
import { studioTools } from "../studios/tool.ts";

const LOOK_MS = 60_000;

type Look = { desktop: string; phone: string; trouble: string[] };

/** Undefined where there is no app to open it in. */
async function opened<T>(
  address: string,
  work: (page: Page) => Promise<T>,
  signal?: AbortSignal,
): Promise<T | undefined> {
  const { visit } = studioTools;
  if (visit === undefined) return undefined;
  return inTurn(async () => {
    const signedIn = await visit();
    try {
      return await withPage(
        { ...SIZES.desktop, timeoutMs: LOOK_MS, signal },
        async (page) => {
          await signIn(page, signedIn);
          await page.open(`${signedIn.url}${address}`);
          await page.settle();
          return work(page);
        },
      );
    } finally {
      await signedIn.leave();
    }
  });
}

/** The page in both sizes, as the app's frame shows it. */
export const look = (
  address: string,
  signal: AbortSignal | undefined,
): Promise<Look | undefined> =>
  opened(
    address,
    async (page) => {
      const desktop = await page.picture();
      const wide = (await viewOf(page))?.faults ?? [];
      await page.size(SIZES.phone);
      await page.settle();
      const narrow = (await viewOf(page))?.faults ?? [];
      return {
        desktop,
        phone: await page.picture(),
        trouble: troubleText(page, [
          ...wide,
          ...narrow
            .filter((fault) => !wide.includes(fault))
            .map((fault) => `At phone size: ${fault}`),
        ]),
      };
    },
    signal,
  );

export const printed = (address: string): Promise<Buffer | undefined> =>
  opened(address, (page) => page.pdf());
