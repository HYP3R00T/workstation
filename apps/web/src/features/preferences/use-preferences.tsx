// The owner's preferences in the page, from two places behind one API:
//
// - Client settings (place `client`: theme, how the message box sends) and key rules are this browser's own. They
//   live in localStorage, never reach Core, and follow changes made in other tabs.
// - Machine settings (place `machine`: which models the picker offers, the log level) belong to the machine's
//   Core, which keeps them with revision checks and sends every change on the event stream. The last copy is
//   cached here so the first paint does not wait for Core.
//
// A browser with no client settings of its own starts once from what Core kept before client settings moved to
// the clients (`earlierClient`), or from the old cache, so nothing set earlier is lost.
import type { KeyRule, Preferences } from "@workstation/protocol";
import {
  type SettingKey,
  settingDefinition,
  settingValue,
  validSettingValue,
} from "@workstation/protocol/settings";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const CLIENT_KEY = "workstation.client";
const MACHINE_KEY = "workstation.machine.local";
/** Where the page cached Core's preferences before the split, client settings included. */
const OLD_CACHE_KEY = "workstation.preferences";

export type ClientPreferences = {
  values: Record<string, unknown>;
  keybindings: KeyRule[];
};

export type PreferencesApi = {
  /** Every set value, client and machine, and the key rules. Undefined until loaded. */
  preferences: ClientPreferences | undefined;
  value(key: SettingKey): unknown;
  isSet(key: SettingKey): boolean;
  /** Set a setting, or reset it to its default with null. */
  set(key: SettingKey, value: unknown): Promise<void>;
  /** Set several settings in one change. */
  setMany(values: Partial<Record<SettingKey, unknown>>): Promise<void>;
  /** Change the key rules from the current ones. */
  updateKeybindings(
    change: (rules: readonly KeyRule[]) => KeyRule[],
  ): Promise<void>;
  /** The last write's problem, for showing. */
  error: string | undefined;
};

const PreferencesContext = createContext<PreferencesApi | undefined>(undefined);

export function usePreferences(): PreferencesApi {
  const api = useContext(PreferencesContext);
  if (api === undefined) {
    throw new Error("usePreferences needs a <PreferencesProvider> around it.");
  }
  return api;
}

function readJson(key: string): unknown {
  try {
    const text = localStorage.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Only the client settings in `values` that are still valid. */
function clientValues(values: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof values !== "object" || values === null) return out;
  for (const [key, value] of Object.entries(values)) {
    const setting = settingDefinition(key);
    if (
      setting?.place === "client" &&
      value !== null &&
      validSettingValue(setting, value)
    ) {
      out[key] = value;
    }
  }
  return out;
}

function keyRules(value: unknown): KeyRule[] {
  return Array.isArray(value)
    ? value.filter(
        (rule): rule is KeyRule =>
          typeof rule === "object" &&
          rule !== null &&
          typeof rule.key === "string" &&
          typeof rule.command === "string",
      )
    : [];
}

function parseClient(value: unknown): ClientPreferences | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as { values?: unknown; keybindings?: unknown };
  return {
    values: clientValues(raw.values),
    keybindings: keyRules(raw.keybindings),
  };
}

/** This browser's client settings; undefined when it has none of its own yet. */
export function clientPreferences(): ClientPreferences | undefined {
  return parseClient(readJson(CLIENT_KEY));
}

/** The client settings to paint with first: this browser's own, else the old cache's. */
export function firstPaintPreferences(): ClientPreferences | undefined {
  return clientPreferences() ?? parseClient(readJson(OLD_CACHE_KEY));
}

function saveClient(client: ClientPreferences): void {
  localStorage.setItem(CLIENT_KEY, JSON.stringify(client));
}

function cachedMachine(): Preferences | undefined {
  const value = readJson(MACHINE_KEY);
  return typeof value === "object" && value !== null
    ? (value as Preferences)
    : undefined;
}

export function PreferencesProvider({
  fromCore,
  children,
}: {
  /** The latest machine preferences from Core's event stream. */
  fromCore: Preferences | undefined;
  children: ReactNode;
}) {
  const [client, setClient] = useState<ClientPreferences | undefined>(
    clientPreferences,
  );
  const [machine, setMachine] = useState(cachedMachine);
  const [error, setError] = useState<string | undefined>();
  const latestMachine = useRef(machine);
  latestMachine.current = machine;
  const latestClient = useRef(client);
  latestClient.current = client;

  const adoptMachine = useCallback((next: Preferences) => {
    latestMachine.current = next;
    setMachine(next);
    const { earlierClient: _, ...rest } = next;
    localStorage.setItem(MACHINE_KEY, JSON.stringify(rest));
  }, []);

  const adoptClient = useCallback((next: ClientPreferences) => {
    latestClient.current = next;
    setClient(next);
    saveClient(next);
  }, []);

  useEffect(() => {
    if (fromCore === undefined) return;
    adoptMachine(fromCore);
    // The first time this browser hears from Core with no client settings of its own, start from what Core
    // kept before the split, or from the old cache, then stop looking: from now on they are this browser's.
    if (latestClient.current === undefined) {
      const earlier =
        parseClient(fromCore.earlierClient) ??
        parseClient(readJson(OLD_CACHE_KEY));
      adoptClient(earlier ?? { values: {}, keybindings: [] });
      localStorage.removeItem(OLD_CACHE_KEY);
    }
  }, [fromCore, adoptMachine, adoptClient]);

  // Another tab of this browser changed the client settings.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CLIENT_KEY) return;
      const next = clientPreferences();
      if (next !== undefined) {
        latestClient.current = next;
        setClient(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  /** Send machine settings based on the latest revision; if another browser changed them first, redo it once. */
  const patchMachine = useCallback(
    async (set: Record<string, unknown>) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const current = latestMachine.current;
        if (current === undefined) {
          setError("This machine's preferences are not loaded yet.");
          return;
        }
        const response = await fetch("/api/preferences", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ revision: current.revision, set }),
        }).catch(() => undefined);
        if (response === undefined) {
          setError("Core did not answer, so the change was not saved.");
          return;
        }
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
          current?: Preferences;
        } & Partial<Preferences>;
        if (response.ok) {
          adoptMachine(body as Preferences);
          return;
        }
        if (response.status === 409 && body.current !== undefined) {
          adoptMachine(body.current);
          continue;
        }
        setError(body.error ?? `Core answered ${response.status}.`);
        return;
      }
      setError("The preferences kept changing elsewhere. Try again.");
    },
    [adoptMachine],
  );

  const setMany = useCallback(
    async (values: Partial<Record<SettingKey, unknown>>) => {
      setError(undefined);
      const forClient: Record<string, unknown> = {};
      const forMachine: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(values)) {
        const setting = settingDefinition(key);
        if (setting === undefined) continue;
        if (setting.place === "machine") {
          forMachine[key] = value;
          continue;
        }
        if (value !== null && !validSettingValue(setting, value)) {
          setError(`That is not a valid value for ${setting.title}.`);
          return;
        }
        forClient[key] = value;
      }
      if (Object.keys(forClient).length > 0) {
        const current = latestClient.current ?? {
          values: {},
          keybindings: [],
        };
        const next = { ...current, values: { ...current.values } };
        for (const [key, value] of Object.entries(forClient)) {
          if (value === null) delete next.values[key];
          else next.values[key] = value;
        }
        adoptClient(next);
      }
      if (Object.keys(forMachine).length > 0) await patchMachine(forMachine);
    },
    [adoptClient, patchMachine],
  );

  const api = useMemo<PreferencesApi>(() => {
    const values = { ...machine?.values, ...client?.values };
    return {
      preferences:
        client === undefined && machine === undefined
          ? undefined
          : { values, keybindings: client?.keybindings ?? [] },
      value: (key) => settingValue(values, key),
      isSet: (key) => key in values,
      set: (key, value) => setMany({ [key]: value }),
      setMany,
      updateKeybindings: async (change) => {
        const current = latestClient.current ?? {
          values: {},
          keybindings: [],
        };
        adoptClient({
          ...current,
          keybindings: change(current.keybindings),
        });
      },
      error,
    };
  }, [client, machine, setMany, adoptClient, error]);
  return (
    <PreferencesContext.Provider value={api}>
      {children}
    </PreferencesContext.Provider>
  );
}
