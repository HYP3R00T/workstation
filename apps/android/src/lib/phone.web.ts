// The app as a page, which is only for trying it on a computer: the browser keeps the cookies and checks certificates.
export type Camera = "allowed" | "refused" | "blocked";

export const phone = {
  trust: (_pins: Record<string, string>): void => undefined,
  hasVpn: (): boolean => false,
  cookiesAt: async (_origin: string): Promise<string> => "",
  setCookie: async (_origin: string, _cookie: string): Promise<void> =>
    undefined,
  hasCamera: async (): Promise<boolean> => true,
  askForCamera: async (): Promise<Camera> => "allowed",
  find: async (_pin: string): Promise<string | undefined> => undefined,
  onNetwork:
    (_then: () => void): (() => void) =>
    () =>
      undefined,
};
