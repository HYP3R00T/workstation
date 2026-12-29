# Not built

Ideas and open ends. None of this is in Workstation yet.

- **Fewer tools.** Workstation has many of its own. Fewer would do.
- **Installing a plugin of Claude Code's** from Workstation is still a pasted command ([Connections](../develop/claude-code.md#connections)).
- **Several computers.** The frame round This computer in Preferences leaves room for a list of them, each with these same pages. With one computer it would be only noise.
- **Add-ons that bring picture models.** They can bring engines for sound and video.
- **An engine for video.** The owner has yet to choose a service. The shape in `models/media/engine.ts` is what the services had in common on 2026-12-23.

## Publishing `@workstation/ui`

Today the package is private and its `exports` point at TypeScript source, which the workspace's Vite and TypeScript read directly. To publish it: add a build (for example `tsdown` or `tsc` to `dist/` with `.d.ts` files and compiled CSS), point `exports` at `dist` (keep `./styles.css`, with its `@source` pointing at the shipped files or the CSS precompiled), drop `private`, give it a real version, and list `react` and `react-dom` as peers (already done). A consumer installs the package plus Tailwind, imports `@workstation/ui/styles.css` after `@import "tailwindcss"`, and defines the shadcn theme tokens. `./sources` is Vite-only and is not part of the published surface. `@workstation/protocol` follows the same steps, with `zod` as its only dependency.
