import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultAllowedOrigins, defineConfig } from "vite";
import { workstationDev } from "./dev-server/workstation-dev.ts";

// In development (pitchfork.toml) Vite serves the app and passes the API and the login link to Core, so the browser sees
// one origin. Both listen on loopback only.
const corePort = process.env.WORKSTATION_CORE_PORT ?? "7431";
const core = `http://127.0.0.1:${corePort}`;
const port = Number(process.env.WORKSTATION_WEB_PORT ?? 5173);
/** The machine folder of Workstation Dev, when this serves its page. */
const dev = process.env.WORKSTATION_DEV;

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(dev === undefined
      ? []
      : [
          workstationDev({
            core,
            host: `dev.localhost:${port}`,
            token: `${dev}/core/token`,
          }),
        ]),
  ],
  ...(dev === undefined ? {} : { cacheDir: `${dev}/vite` }),
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Every icon there is, as the one file the package also has. Asked for by its usual name, the whole set would join
      // the few icons the app imports, and be loaded with them at every start.
      "every-icon": fileURLToPath(
        new URL(
          "./node_modules/lucide-react/dist/cjs/lucide-react.js",
          import.meta.url,
        ),
      ),
    },
  },
  // Core's policy allows fonts from the app itself only, so none is put into the stylesheet.
  build: {
    rolldownOptions: {
      input: ["index.html", "studio-frame.html"].map((name) =>
        fileURLToPath(new URL(name, import.meta.url)),
      ),
    },
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
  },
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    // A studio's frame has an origin of its own, which a browser names "null".
    cors: { origin: [defaultAllowedOrigins, "null"] },
    proxy: {
      "/api": {
        target: core,
        // The page's live lines.
        ws: true,
      },
      "/login": { target: core },
    },
  },
});
