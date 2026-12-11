import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/index.css";
import App from "@/app/App.tsx";
import { ErrorBoundary } from "@/components/ErrorBoundary.tsx";
import { TooltipProvider } from "@/components/ui/tooltip.tsx";
import { firstPaintPreferences } from "@/features/preferences/use-preferences.tsx";
import { appearanceFrom, startTheme } from "@/lib/theme.ts";

// Paint with the last known theme before Core answers, so there is no flash.
startTheme(appearanceFrom(firstPaintPreferences()?.values));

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
