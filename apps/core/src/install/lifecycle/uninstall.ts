// Taking the app away. The owner's data and the machine folder stay as they are, so installing again finds everything.
import { existsSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { appAt } from "../../base/storage/app.ts";
import { type Home, isUsual } from "../../base/storage/home.ts";
import { isApp } from "./app.ts";
import { removeDesktop } from "./desktop.ts";
import { removeService } from "./service.ts";
import { runningCore, stopCore } from "./swap.ts";

export async function uninstall(home: Home): Promise<void> {
  const core = runningCore(home);
  if (core !== undefined && isApp(core, home)) await stopCore(core);
  if (isUsual(home)) removeService();
  const app = appAt(home.app);
  rmSync(home.command, { force: true });
  await removeDesktop(home);
  // Only what the app put there.
  for (const path of [
    ...[app.current, app.previous, app.about, app.versions],
    join(app.root, "from-source"),
    join(app.root, "left.json"),
    join(app.root, "links.json"),
    home.staging,
  ])
    rmSync(path, { recursive: true, force: true });
  if (existsSync(app.root) && readdirSync(app.root).length === 0)
    rmdirSync(app.root);
}
