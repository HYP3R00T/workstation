// Studios & widgets: how long studios stay loaded and what each may use.
import type { SettingDefinition } from "../definition.ts";

export const STUDIOS = [
  {
    key: "studios.keepLoaded",
    tab: "studios",
    title: "Studios that stay loaded",
    description:
      "The ones you used last open at once and as you left them. Each takes about 70 MB, and all are let go while this computer is short of memory.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "3",
    range: { min: 0, max: 8, unit: "" },
    options: [
      { value: "0", label: "None" },
      { value: "1", label: "1" },
      { value: "3", label: "3" },
      { value: "5", label: "5" },
    ],
    custom: true,
  },
  {
    key: "studios.memory",
    tab: "studios",
    title: "Memory for each studio",
    description:
      "While limits are on under System: what its background part may use, with the programs it starts. At the limit it ends and starts again. One studio can have its own, under Limits in its menu.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "512",
    range: { min: 128, max: 65536, unit: " MB" },
    options: [
      { value: "256", label: "256 MB" },
      { value: "512", label: "512 MB" },
      { value: "1024", label: "1 GB" },
      { value: "2048", label: "2 GB" },
    ],
    custom: true,
  },
  {
    key: "studios.restMinutes",
    tab: "studios",
    title: "Shut down a studio nobody uses after",
    description:
      "Its process ends, which frees 60 to 90 MB, and it starts again in about half a second when you, an agent or a schedule needs it. One that plays sound, runs a job or still has a change to undo stays on.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "10",
    range: { min: 6, max: 1440, unit: " minutes" },
    options: [
      { value: "10", label: "10 minutes" },
      { value: "30", label: "30 minutes" },
      { value: "60", label: "1 hour" },
      { value: "240", label: "4 hours" },
      { value: "0", label: "Never" },
    ],
    custom: true,
  },
] as const satisfies readonly SettingDefinition[];
