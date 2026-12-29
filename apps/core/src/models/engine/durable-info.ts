// Which Pi Durable is installed and where its built files are: for the version in messages and for Preferences, which
// shows a tool's code. The only place besides the re-export files that names the package.
import { createRequire } from "node:module";
import { dirname } from "node:path";

const require = createRequire(import.meta.url);

export const DURABLE_PACKAGE = "@earendil-works/pi-durable";
const packageJson = require.resolve(`${DURABLE_PACKAGE}/package.json`);

/** The folder of the installed package. */
export const durableDir = dirname(packageJson);
export const durableVersion = (require(packageJson) as { version: string })
  .version;
