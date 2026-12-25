import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/index.css";
import { ErrorBoundary, TooltipProvider } from "@workstation/ui";
import "@/features/appearance/reading.ts";
import App from "@/app/App.tsx";
import "@/lib/scrollbars.ts";
import { appearanceFrom, startTheme } from "@/lib/theme.ts";
import { clientPreferences } from "@/state/preferences.tsx";

// Paint with the last known theme before Core answers, so there is no flash.
startTheme(appearanceFrom(clientPreferences()?.values));

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary where="app" className="h-dvh">
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </ErrorBoundary>
  </StrictMode>,
);
