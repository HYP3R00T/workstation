// What this computer is: its system, processor, graphics cards and memory, for the Activity page. Read once and kept, since
// none of it changes while Core runs. Each part is looked for by itself, and one that this system does not tell, or tells
// only its administrator, is left out.
import { execFile } from "node:child_process";
import { readdir, readFile, realpath } from "node:fs/promises";
import { cpus, hostname, platform, release, totalmem, uptime } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import type { MachineFacts } from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import { systemProgram } from "../../base/shared/system-programs.ts";

const run = promisify(execFile);
/** The driver's own tool first has to wake a card that sleeps. */
const WAKES_MS = 5000;
const MAKERS: Record<string, "nvidia" | "intel" | "amd"> = {
  "0x10de": "nvidia",
  "0x8086": "intel",
  "0x1002": "amd",
};
const MAKER = { nvidia: "NVIDIA", intel: "Intel", amd: "AMD" } as const;

let known: Promise<MachineFacts> | undefined;

export function machineFacts(): Promise<MachineFacts> {
  known ??= readFacts();
  return known;
}

/** `root` is another folder than `/` in tests. */
export async function readFacts(root = "/"): Promise<MachineFacts> {
  const text = (...path: string[]) =>
    readFile(join(root, ...path), "utf8").catch(() => "");
  const [release_, cpuinfo, meminfo, cards, speeds, built] = await Promise.all([
    text("etc/os-release"),
    text("proc/cpuinfo"),
    text("proc/meminfo"),
    cardsIn(root, text),
    topSpeed(root, text),
    builtIn(root, text),
  ]);
  const swap = Number(/^SwapTotal:\s*(\d+)/m.exec(meminfo)?.[1] ?? 0) * 1024;
  const cores = coresIn(cpuinfo);
  return {
    os: systemIn(release_),
    hostname: hostname(),
    bootedAt: Math.round(Date.now() - uptime() * 1000),
    kernel: release(),
    cpu: {
      name: cpuName(cpus()[0]?.model ?? ""),
      threads: cpus().length,
      ...given({ cores, maxGhz: speeds }),
    },
    cards,
    memory: built ?? totalmem(),
    ...given({
      desktop: desktopIn(process.env.XDG_CURRENT_DESKTOP),
      swap: swap || undefined,
    }),
  };
}

/** From /etc/os-release, which every Linux has; another system says only which it is. */
export function systemIn(text: string): MachineFacts["os"] {
  const value = (name: string) =>
    new RegExp(`^${name}=["']?(.*?)["']?$`, "m").exec(text)?.[1] || undefined;
  const id = value("ID");
  if (id === undefined)
    return platform() === "darwin"
      ? { id: "macos", name: "macOS" }
      : { id: platform(), name: platform() === "linux" ? "Linux" : platform() };
  return {
    id,
    name: value("PRETTY_NAME") ?? value("NAME") ?? id,
    ...given({ like: value("ID_LIKE")?.split(" ") }),
  };
}

/** "ubuntu:GNOME" goes from what the maker changed to what it is. */
const desktopIn = (names: string | undefined): string | undefined =>
  names?.split(":").at(-1) || undefined;

/** Without what makers add: "11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40GHz" is an "Intel Core i5-1135G7". */
export const cpuName = (model: string): string =>
  model
    .replaceAll(/\((R|TM|tm)\)/g, "")
    .replace(/^\d+\w\w Gen /, "")
    .replace(/ @ .*$| with .* Graphics$/, "")
    .replaceAll(/ (CPU|Processor|\d+-Core)\b/g, "")
    .replaceAll(/\s+/g, " ")
    .trim();

/** Real cores; a thread names the processor and the core it is on. */
export function coresIn(cpuinfo: string): number | undefined {
  const found = new Set<string>();
  for (const thread of cpuinfo.split("\n\n")) {
    const core = /^core id\s*:\s*(\d+)/m.exec(thread)?.[1];
    if (core !== undefined)
      found.add(`${/^physical id\s*:\s*(\d+)/m.exec(thread)?.[1]} ${core}`);
  }
  return found.size || undefined;
}

type ReadText = (...path: string[]) => Promise<string>;

/** The highest any core goes up to, in GHz. */
async function topSpeed(
  root: string,
  text: ReadText,
): Promise<number | undefined> {
  const folder = "sys/devices/system/cpu";
  const names = await readdir(join(root, folder)).catch(() => []);
  const all = await Promise.all(
    names
      .filter((name) => /^cpu\d+$/.test(name))
      .map((name) => text(folder, name, "cpufreq/cpuinfo_max_freq")),
  );
  const most = Math.max(0, ...all.map((kilohertz) => Number(kilohertz) || 0));
  return most === 0 ? undefined : Math.round(most / 100_000) / 10;
}

/** The memory that is in the computer, of which the system keeps some for itself before it counts the rest. */
async function builtIn(
  root: string,
  text: ReadText,
): Promise<number | undefined> {
  const folder = "sys/devices/system/memory";
  const size = Number.parseInt(await text(folder, "block_size_bytes"), 16);
  const names = await readdir(join(root, folder)).catch(() => []);
  const blocks = names.filter((name) => /^memory\d+$/.test(name)).length;
  return size * blocks || undefined;
}

type Card = MachineFacts["cards"][number];

/** The card with memory of its own comes first. */
async function cardsIn(root: string, text: ReadText): Promise<Card[]> {
  const folder = "sys/class/drm";
  const names = await readdir(join(root, folder)).catch(() => []);
  const found = await Promise.all(
    names
      .filter((name) => /^card\d+$/.test(name))
      .map(async (name) => {
        const device = [folder, name, "device"] as const;
        const maker = MAKERS[(await text(...device, "vendor")).trim()];
        // A virtual one, or of a maker that names none of its cards.
        if (maker === undefined) return [];
        const id = (await text(...device, "device")).trim().slice(2);
        const memory = Number(await text(...device, "mem_info_vram_total"));
        const slot = basename(
          await realpath(join(root, ...device)).catch(() => ""),
        );
        return [{ maker, id, slot, memory: memory || undefined }];
      }),
  );
  const cards = found.flat();
  const driver = cards.some(({ maker }) => maker === "nvidia")
    ? await nvidiaSays()
    : [];
  const listed =
    cards.length === 0 ? "" : await text("usr/share/hwdata/pci.ids");
  return cards
    .map(({ maker, id, slot, memory }): Card => {
      const said = driver.find((one) => slot !== "" && one.slot.endsWith(slot));
      const name = said?.name ?? pciName(listed, maker, id);
      return {
        maker,
        name: name === undefined ? MAKER[maker] : cardName(maker, name),
        ...given({ memory: said?.memory ?? memory }),
      };
    })
    .sort((a, b) => (b.memory ?? 0) - (a.memory ?? 0));
}

const cardName = (maker: keyof typeof MAKER, name: string): string => {
  const plain = name
    .replaceAll(/\((R|TM)\)/g, "")
    .replace(/ Laptop GPU$| Mobile$| \/ Max-Q$/g, "")
    .trim();
  return plain.startsWith(MAKER[maker]) ? plain : `${MAKER[maker]} ${plain}`;
};

/** A device's name in the list every Linux has of them, of which the part in brackets is the one on the box. */
export function pciName(
  list: string,
  maker: keyof typeof MAKER,
  id: string,
): string | undefined {
  const vendor = Object.keys(MAKERS).find((key) => MAKERS[key] === maker);
  const from = list.indexOf(`\n${vendor?.slice(2)}  `);
  if (from < 0 || id === "") return undefined;
  const next = list.slice(from + 1).search(/\n[0-9a-f]{4} {2}/);
  const own = list.slice(from, next < 0 ? undefined : from + 1 + next);
  const line = new RegExp(`\n\t${id}  (.*)`).exec(own)?.[1];
  return line === undefined ? undefined : (/\[(.+)\]/.exec(line)?.[1] ?? line);
}

/** NVIDIA's driver alone knows how much memory its cards have. */
async function nvidiaSays(): Promise<
  { slot: string; name: string; memory: number | undefined }[]
> {
  const program = systemProgram("nvidia-smi");
  if (program === undefined) return [];
  try {
    const { stdout } = await run(
      program,
      [
        "--query-gpu=pci.bus_id,name,memory.total",
        "--format=csv,noheader,nounits",
      ],
      { timeout: WAKES_MS },
    );
    return stdout
      .trim()
      .split("\n")
      .map((line) => {
        const [slot = "", name = "", memory] = line.split(", ");
        return {
          ...{ slot: slot.toLowerCase(), name },
          memory: Number(memory) * 1024 ** 2 || undefined,
        };
      });
  } catch {
    return [];
  }
}
