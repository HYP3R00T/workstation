// The computer's own file picker, opened by Core on the machine it runs on: zenity or kdialog on Linux, AppleScript on
// macOS. A browser cannot hand back real paths from its own picker, but Core runs beside the owner's desktop, so it
// can show the system's dialog and return what was chosen. Without a desktop (a server, an SSH session) there is none.
import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { delimiter, join } from "node:path";

export type PickRequest = {
  /** A folder, or one or more files. */
  kind: "folder" | "files";
  title: string;
  /** Where the dialog starts. */
  start?: string | undefined;
};

/** Opens the system's picker; resolves to the chosen paths, empty when the owner cancels. */
export type NativePicker = {
  readonly name: string;
  pick(request: PickRequest): Promise<string[]>;
};

type Run = { command: string; args: string[] };

async function onPath(command: string): Promise<boolean> {
  for (const folder of (process.env.PATH ?? "").split(delimiter)) {
    if (folder === "") continue;
    const found = await access(join(folder, command), constants.X_OK).then(
      () => true,
      () => false,
    );
    if (found) return true;
  }
  return false;
}

/** Runs the dialog; a non-zero exit with no output is a cancel. */
function run({ command, args }: Run): Promise<string[]> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: 30 * 60_000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        const paths = stdout
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== "");
        if (error !== null && paths.length === 0) {
          // zenity and kdialog exit 1 on Cancel; osascript reports -128.
          const code = (error as { code?: unknown }).code;
          if (code === 1 || /-128/.test(String(error.message)))
            return resolve([]);
          return reject(error);
        }
        resolve(paths);
      },
    );
  });
}

const slash = (path: string) => (path.endsWith("/") ? path : `${path}/`);

function zenity(request: PickRequest): Run {
  const args = ["--file-selection", `--title=${request.title}`];
  if (request.kind === "folder") args.push("--directory");
  else args.push("--multiple", "--separator=\n");
  if (request.start !== undefined)
    args.push(`--filename=${slash(request.start)}`);
  return { command: "zenity", args };
}

function kdialog(request: PickRequest): Run {
  const start = request.start ?? process.env.HOME ?? "/";
  return request.kind === "folder"
    ? {
        command: "kdialog",
        args: ["--title", request.title, "--getexistingdirectory", start],
      }
    : {
        command: "kdialog",
        args: [
          "--title",
          request.title,
          "--getopenfilename",
          start,
          "--multiple",
          "--separate-output",
        ],
      };
}

function appleScript(request: PickRequest): Run {
  const quote = (text: string) =>
    `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  const at =
    request.start === undefined
      ? ""
      : ` default location (POSIX file ${quote(request.start)})`;
  const script =
    request.kind === "folder"
      ? `POSIX path of (choose folder with prompt ${quote(request.title)}${at})`
      : `set chosen to choose file with prompt ${quote(request.title)}${at} with multiple selections allowed
set out to ""
repeat with item_ in chosen
set out to out & POSIX path of item_ & linefeed
end repeat
return out`;
  return { command: "osascript", args: ["-e", script] };
}

/** The picker this machine has, or undefined when there is no desktop to show one on. */
export async function findNativePicker(): Promise<NativePicker | undefined> {
  if (process.platform === "darwin")
    return { name: "macOS", pick: (request) => run(appleScript(request)) };
  if (process.platform !== "linux") return undefined;
  if (
    process.env.DISPLAY === undefined &&
    process.env.WAYLAND_DISPLAY === undefined
  )
    return undefined;
  if (await onPath("zenity"))
    return { name: "zenity", pick: (request) => run(zenity(request)) };
  if (await onPath("kdialog"))
    return { name: "kdialog", pick: (request) => run(kdialog(request)) };
  return undefined;
}
