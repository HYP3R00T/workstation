// The global coordinator's page.
import { DEFAULT_ADMIN_MODE, type SettingDefinition } from "../definition.ts";

export const COORDINATOR = [
  {
    key: "coordinator.adminMode",
    tab: "coordinator",
    title: "Admin mode",
    description:
      "How much of the running Workstation the global coordinator may inspect or change, by blast radius.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: DEFAULT_ADMIN_MODE,
    options: [
      { value: "off", label: "Off" },
      { value: "read", label: "Inspect" },
      { value: "organize", label: "Organize" },
      { value: "settings", label: "Settings" },
      { value: "full", label: "Full" },
    ],
    custom: true,
  },
] as const satisfies readonly SettingDefinition[];
