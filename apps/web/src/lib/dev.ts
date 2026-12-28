// Whether this page is Workstation Dev's: its server says so in the page, with the branch and folder of the code
// (apps/web/dev-server/workstation-dev.ts).
export const DEV_FROM: string | undefined =
  typeof document === "undefined"
    ? undefined
    : (document.querySelector<HTMLMetaElement>('meta[name="workstation-dev"]')
        ?.content ?? undefined);

/** What this Workstation is called in the window's title. */
export const NAME = DEV_FROM === undefined ? "Workstation" : "Workstation Dev";
