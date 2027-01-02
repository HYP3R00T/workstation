// How busy this machine is: its CPU, memory and disk now, the last minutes of them, and what uses the most.

import { z } from "zod";

export const LoadSample = z.object({
  at: z.number(),
  cpu: z.number(),
  memory: z.number(),
});

export type LoadSample = z.infer<typeof LoadSample>;

/** `GET /api/machine`. */
export const MachineLoad = z.object({
  hostname: z.string(),
  /** Logical CPUs. */
  cores: z.number(),
  /** Percent of all CPUs together, over the last second. */
  cpu: z.number(),
  memoryUsed: z.number(),
  memoryTotal: z.number(),
  /** The disk that holds the home folder, when Core could read it. */
  diskUsed: z.number().optional(),
  diskTotal: z.number().optional(),
  /** The last half minute, a reading each second, oldest first. Absent from an older Core. */
  recent: z.array(LoadSample).optional(),
});

export type MachineLoad = z.infer<typeof MachineLoad>;

/** One program, all its processes together, by name only: command lines can hold secrets. */
export const ProgramLoad = z.object({
  name: z.string(),
  /** Percent of all CPUs together. */
  cpu: z.number(),
  memory: z.number(),
  /** Bytes a second it reads from and writes to disks. Absent where Core may not know, as of another user's. */
  disk: z.number().optional(),
});

export type ProgramLoad = z.infer<typeof ProgramLoad>;

/** `GET /api/machine/detail`: read only while someone looks, because listing programs costs a little. */
export const MachineDetail = z.object({
  /** The last five minutes, oldest first. */
  history: z.array(LoadSample),
  /** The memory agents and studios use; absent where this system does not say. */
  work: z
    .object({
      used: z.number(),
      /** What they may use together, while limits are on. */
      most: z.number().optional(),
      /** New work waits until some of it is free. */
      short: z.boolean(),
    })
    .optional(),
  /** What uses the most, and `rest` for all others; absent where this system does not say. */
  programs: z
    .object({
      /** The busiest by each measure together, so that the page can put them in the order of any. */
      top: z.array(ProgramLoad),
      /** Each studio that runs, with the programs it started. */
      studios: z.array(ProgramLoad),
      rest: ProgramLoad,
      /** Bytes a second of all disks together. */
      disk: z.object({ read: z.number(), write: z.number() }).optional(),
    })
    .optional(),
});

export type MachineDetail = z.infer<typeof MachineDetail>;

/** `GET /api/machine/facts`: what this computer is. What its system does not tell is absent. */
export type MachineFacts = {
  /** `like`: the ids of the systems it is made from. */
  os: { id: string; name: string; like?: string[] };
  hostname: string;
  bootedAt: number;
  kernel: string;
  desktop?: string;
  cpu: { name: string; cores?: number; threads: number; maxGhz?: number };
  /** Without `memory`, it uses the computer's. */
  cards: {
    maker: "nvidia" | "intel" | "amd";
    name: string;
    memory?: number;
  }[];
  memory: number;
  swap?: number;
};
