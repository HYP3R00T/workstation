// The owner's own git sign-in for one site, asked of git as any of their commands would, for a private add-on they said
// yes to. It is not kept, and goes only to the fetch it was asked for. git's settings can name a program to run and an
// agent can change them, so this runs inside the fence.
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { RequestError } from "../../../base/shared/errors.ts";
import { fenced } from "../../../safety/fence/fence.ts";

export type GitSignIn = { name: string; password: string };

export async function gitSignInFor(url: string): Promise<GitSignIn> {
  const { protocol, host, pathname } = new URL(url);
  const said = await new Promise<string>((resolve) => {
    const child = execFile(
      ...fenced("git", ["-c", "core.askPass=", "credential", "fill"]),
      {
        cwd: tmpdir(),
        timeout: 20_000,
        env: {
          ...process.env,
          // Nobody is there to type.
          GIT_TERMINAL_PROMPT: "0",
          GIT_ASKPASS: "",
          SSH_ASKPASS: "",
          GCM_INTERACTIVE: "never",
          LC_ALL: "C",
        },
      },
      (error, stdout) => resolve(error === null ? stdout : ""),
    );
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(
      `protocol=${protocol.slice(0, -1)}\nhost=${host}\npath=${pathname.slice(1)}\n\n`,
    );
  });
  const value = (key: string) =>
    said
      .split("\n")
      .find((line) => line.startsWith(`${key}=`))
      ?.slice(key.length + 1) ?? "";
  // Only one for this very site: a helper can answer for another.
  if (value("host") !== host || value("password") === "")
    throw new RequestError(
      400,
      `git has no sign-in for ${host}. ${host === "github.com" ? "Run gh auth login in a terminal first." : "Fetch from it once in a terminal first."}`,
    );
  return { name: value("username"), password: value("password") };
}
