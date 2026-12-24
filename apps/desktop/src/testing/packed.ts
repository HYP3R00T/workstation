// Packs the desktop app once for the tests that need it packed (vitest.packed.config.ts), and gives them its folder.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { noDesk } from "./desk.ts";

declare module "vitest" {
  interface ProvidedContext {
    /** The folder of the packed app; nothing in an ordinary run. */
    app: string | undefined;
  }
}

const DESKTOP = join(import.meta.dirname, "../..");

export default function setup(project: TestProject): () => void {
  if (noDesk !== undefined) throw new Error(noDesk);
  // On the disk, not in memory: it is large.
  mkdirSync(join(DESKTOP, ".cache"), { recursive: true });
  const to = mkdtempSync(join(DESKTOP, ".cache/packed-"));
  const remove = () => rmSync(to, { recursive: true, force: true });
  try {
    execFileSync(
      process.execPath,
      [join(DESKTOP, "scripts/pack.ts"), "--to", to],
      { stdio: "inherit" },
    );
  } catch (error) {
    remove();
    throw error;
  }
  project.provide("app", join(to, `workstation-desktop-${process.arch}`));
  return remove;
}
