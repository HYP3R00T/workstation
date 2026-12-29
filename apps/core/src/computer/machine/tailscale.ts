// Having Tailscale hand on what the owner's devices ask to Core: `tailscale serve`, on the one address their private
// network gives this computer. It looks first, says in plain words what is missing, and never takes the place of
// something else that is shared there.
import { execFile } from "node:child_process";
import type { TailscaleNeed } from "@workstation/protocol";
import { originAt } from "../../base/shared/address.ts";
import { systemProgram } from "../../base/shared/system-programs.ts";

/** What the program said, or undefined when it is not installed. */
export type RunTailscale = (
  args: readonly string[],
) => Promise<{ ok: boolean; out: string } | undefined>;

export const runTailscale: RunTailscale = (args) => {
  const program = systemProgram("tailscale");
  if (program === undefined) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    execFile(
      program,
      [...args],
      // It waits without end for someone to press something on a page, which its words then name.
      { timeout: 15_000 },
      (error, stdout, stderr) =>
        resolve({ ok: error === null, out: `${stdout}\n${stderr}`.trim() }),
    );
  });
};

type Status = {
  BackendState?: string;
  Self?: { DNSName?: string } | null;
  CertDomains?: string[] | null;
};
type Served = {
  TCP?: Record<string, { HTTPS?: boolean }> | null;
  Web?: Record<
    string,
    { Handlers?: Record<string, { Proxy?: string }> | null }
  > | null;
  AllowFunnel?: Record<string, boolean> | null;
};

type Found = {
  /** `https://computer.example.ts.net`. */
  address: string;
  /** It hands on to Core already. */
  ours: boolean;
};

const HELP = "https://tailscale.com/kb/1153/enabling-https";
const OPERATOR = "sudo tailscale set --operator=$USER";

function parsed<T>(text: string): T | undefined {
  try {
    // A warning may stand around it.
    return JSON.parse(
      text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1),
    ) as T;
  } catch {
    return undefined;
  }
}

/** Where a page of Tailscale's is named that the owner has to go to. */
const linkIn = (text: string): string | undefined =>
  /https:\/\/(?:login|console)\.tailscale\.com\/\S+/.exec(text)?.[0];

/** What stands at the address now; or what is missing before anything can. */
export async function lookAtTailscale(
  port: number,
  run: RunTailscale,
): Promise<{ found: Found } | { need: TailscaleNeed }> {
  const said = await run(["status", "--json"]);
  if (said === undefined)
    return {
      need: {
        what: "install",
        text: "Tailscale is not installed on this computer.",
        link: "https://tailscale.com/download",
      },
    };
  const status = parsed<Status>(said.out);
  if (status === undefined)
    return {
      need: {
        what: "start",
        text: "Tailscale does not run on this computer.",
        command: "sudo systemctl enable --now tailscaled",
      },
    };
  if (status.BackendState === "NeedsLogin")
    return {
      need: {
        what: "sign-in",
        text: "Tailscale is not signed in on this computer.",
        command: "sudo tailscale up",
      },
    };
  if (status.BackendState !== "Running")
    return {
      need: {
        what: "start",
        text: "Tailscale is off on this computer.",
        command: "tailscale up",
      },
    };
  const name = status.Self?.DNSName?.replace(/\.$/, "") ?? "";
  if (name === "" || !(status.CertDomains ?? []).includes(name))
    return {
      need: {
        what: "https",
        text: "Your Tailscale network has no HTTPS yet. Turn on MagicDNS and HTTPS Certificates on its DNS page.",
        link: "https://login.tailscale.com/admin/dns",
      },
    };

  const serve = await run(["serve", "status", "--json"]);
  const served = parsed<Served>(serve?.out ?? "");
  if (serve?.ok !== true || served === undefined)
    return { need: failed(serve?.out ?? "") };
  const at = `${name}:443`;
  if (served.AllowFunnel?.[at] === true)
    return {
      need: {
        what: "funnel",
        text: "Tailscale Funnel opens this computer's address to the whole internet. Workstation is not for that. Turn it off first.",
        command: "tailscale funnel --https=443 off",
      },
    };
  const handlers = Object.entries(served.Web?.[at]?.Handlers ?? {});
  const ours =
    handlers.length === 1 &&
    handlers[0]?.[0] === "/" &&
    [originAt(port), `http://localhost:${port}`].includes(
      handlers[0][1].Proxy ?? "",
    );
  if (!ours && (handlers.length > 0 || served.TCP?.["443"] !== undefined))
    return {
      need: {
        what: "port",
        text: "Something else is shared at this computer's Tailscale address. Workstation leaves it alone. Look at it first.",
        command: "tailscale serve status",
      },
    };
  return { found: { address: `https://${name}`, ours } };
}

/** What went wrong, from Tailscale's own words. */
function failed(out: string): TailscaleNeed {
  if (/access denied|operator/i.test(out))
    return {
      what: "rights",
      text: "Tailscale lets only the administrator share something. Allow yourself once.",
      command: OPERATOR,
    };
  const link = linkIn(out);
  if (link !== undefined)
    return {
      what: "https",
      text: "Your Tailscale network does not allow sharing yet. Allow it on its page, then try again.",
      link,
    };
  return {
    what: "failed",
    text: `Tailscale said: ${out.split("\n")[0]?.slice(0, 300) || "nothing"}`,
    link: HELP,
  };
}

/** Has Tailscale hand on to Core at `port`: the address, or what is missing. */
export async function shareByTailscale(
  port: number,
  run: RunTailscale,
): Promise<{ address: string } | { need: TailscaleNeed }> {
  const before = await lookAtTailscale(port, run);
  if ("need" in before) return before;
  const { address, ours } = before.found;
  if (ours) return { address };
  const said = await run(["serve", "--bg", "--https=443", originAt(port)]);
  // What stands there says more than how the program ended.
  const after = await lookAtTailscale(port, run);
  if ("need" in after) return after;
  return after.found.ours ? { address } : { need: failed(said?.out ?? "") };
}

/** Takes it away again, when it is there and Core's. */
export async function unshareByTailscale(
  port: number,
  run: RunTailscale,
): Promise<void> {
  const seen = await lookAtTailscale(port, run);
  if ("found" in seen && seen.found.ours)
    await run(["serve", "--https=443", "off"]);
}
