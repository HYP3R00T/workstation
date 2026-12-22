import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultAllowedOrigins, defineConfig } from "vite";

// In development Vite serves the app and passes the API and the login link to Core, so the browser sees one origin.
// Both listen on loopback only. The ports match Core's defaults; override them with the same environment variables.
const corePort = process.env.WORKSTATION_CORE_PORT ?? "7431";
const core = `http://127.0.0.1:${corePort}`;

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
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
    port: Number(process.env.WORKSTATION_WEB_PORT ?? 5173),
    strictPort: true,
    // A studio's frame has an origin of its own, which a browser names "null".
    cors: { origin: [defaultAllowedOrigins, "null"] },
    proxy: {
      "/api": {
        target: core,
        // When Core stops, end the browser's event stream too, so the page notices at once and reconnects.
        configure: (proxy) => {
          proxy.on("proxyRes", (proxyRes, _req, res) => {
            proxyRes.on("close", () => {
              if (!res.writableEnded) res.destroy();
            });
          });
        },
      },
      "/login": { target: core },
    },
  },
});
