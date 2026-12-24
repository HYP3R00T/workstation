// Makes the package of a folder of source (pack/pack.ts), whose packages are installed and whose page is built:
//
//   node apps/core/src/cli/pack.ts --to <folder> [--commit <commit>] [--subject <text>] [--release] [--file]
//     [--desktop <workstation-desktop-….tar.gz> [--desktop-url <address>]]
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pack, packFile } from "../pack/pack.ts";
import { CODE } from "../storage/app.ts";
import { downloadOf } from "../storage/download.ts";

const { values } = parseArgs({
  options: {
    to: { type: "string" },
    commit: { type: "string", default: "" },
    subject: { type: "string", default: "" },
    /** It is published with the version its package.json says (.github/workflows/release.yml). */
    release: { type: "boolean", default: false },
    /** Also as one file beside it. */
    file: { type: "boolean", default: false },
    /** The desktop app that belongs with it (apps/desktop/scripts/pack.ts), and where that will be got from. */
    desktop: { type: "string" },
    "desktop-url": { type: "string" },
  },
});
if (values.to === undefined) throw new Error("Say where: --to <folder>.");
const folder = resolve(values.to);
await pack(resolve(CODE), folder, {
  commit: values.commit,
  subject: values.subject,
  ...(values.release ? { release: true } : {}),
  ...(values.desktop === undefined
    ? {}
    : { desktop: downloadOf(resolve(values.desktop), values["desktop-url"]) }),
});
console.log(values.file ? packFile(folder, dirname(folder)) : folder);
