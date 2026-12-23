// Makes the package of a folder of source (pack/pack.ts), whose packages are installed and whose page is built:
//
//   node apps/core/src/cli/pack.ts --to <folder> [--commit <commit>] [--subject <text>] [--file]
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pack, packFile } from "../pack/pack.ts";
import { CODE } from "../storage/app.ts";

const { values } = parseArgs({
  options: {
    to: { type: "string" },
    commit: { type: "string", default: "" },
    subject: { type: "string", default: "" },
    /** Also as one file beside it. */
    file: { type: "boolean", default: false },
  },
});
if (values.to === undefined) throw new Error("Say where: --to <folder>.");
const folder = resolve(values.to);
await pack(resolve(CODE), folder, {
  commit: values.commit,
  subject: values.subject,
});
console.log(values.file ? packFile(folder, dirname(folder)) : folder);
