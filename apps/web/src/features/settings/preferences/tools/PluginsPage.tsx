// Preferences › Plugins: those Claude Code installed, for every project and both programs. docs/designs/abilities.md
import { PluginsSection } from "@/features/settings/connections/PluginsSection.tsx";

export function PluginsPage() {
  return (
    <div className="flex flex-col gap-10 py-2">
      <PluginsSection />
    </div>
  );
}
