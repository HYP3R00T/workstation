// Pages Workstation did not write, shown in a frame of the app: a policy keeps them apart from it. Even with scripts
// they have an origin of their own, no network and no way to the app or its session.
export const apartHeaders = (scripts: boolean): Record<string, string> => ({
  "x-frame-options": "SAMEORIGIN",
  "content-security-policy": `${scripts ? "sandbox allow-scripts" : "sandbox"}; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors 'self'${scripts ? "; script-src 'unsafe-inline'" : ""}`,
});

/** An agent's piece of HTML as a page that looks at home in the chat. */
export const cardPage = (html: string, dark: boolean): string =>
  `<!doctype html><meta charset="utf-8"><style>:root{color-scheme:${dark ? "dark" : "light"}}body{margin:0;font:14px/1.5 system-ui,sans-serif;color:${dark ? "#efefef" : "#191919"}}</style>${html}`;
