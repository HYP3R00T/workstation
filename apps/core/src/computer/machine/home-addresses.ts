// The addresses this computer has on the owner's home network, and what its firewall needs to let a device in there.
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { isPrivateAddress } from "@workstation/protocol/connect-link";

/** Networks that programs made on this computer, and tunnels to other networks: no device at home is on them. */
const MADE_HERE =
  /^(docker|br-|veth|virbr|vmnet|vboxnet|podman|cni|flannel|lxc|lxd|incus|waydroid|tailscale|zt|tun|tap|wg|ppp|proton|nordlynx|mullvad)/;

type Interfaces = ReturnType<typeof networkInterfaces>;

const homeOnes = (interfaces: Interfaces) =>
  Object.entries(interfaces)
    .filter(([name]) => !MADE_HERE.test(name))
    .flatMap(([, addresses]) => addresses ?? [])
    .filter(
      ({ family, internal, address }) =>
        family === "IPv4" && !internal && isPrivateAddress(address),
    );

export const homeAddresses = (
  interfaces: Interfaces = networkInterfaces(),
): string[] => homeOnes(interfaces).map(({ address }) => address);

/** `192.168.1.20/24` as the network it is in: `192.168.1.0/24`. */
function networkOf(cidr: string): string {
  const [address = "", bits = "32"] = cidr.split("/");
  const number = address
    .split(".")
    .reduce((all, part) => all * 256 + Number(part), 0);
  const size = 2 ** (32 - Number(bits));
  const first = Math.floor(number / size) * size;
  return `${[24, 16, 8, 0].map((shift) => Math.floor(first / 2 ** shift) % 256).join(".")}/${bits}`;
}

const readOrNothing = (path: string): string => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

/**
 * The command that lets devices at home reach `port`, when ufw is on and has no rule for it that can be seen. Many
 * systems keep the rules from everyone but root: then it is told though it may have been run.
 */
export function firewallCommand(
  port: number,
  interfaces: Interfaces = networkInterfaces(),
  read = readOrNothing,
): string | undefined {
  if (!/^ENABLED=yes/im.test(read("/etc/ufw/ufw.conf"))) return undefined;
  if (
    new RegExp(`^### tuple ### allow (tcp|any) ${port} `, "m").test(
      read("/etc/ufw/user.rules"),
    )
  )
    return undefined;
  const [first] = homeOnes(interfaces);
  return first?.cidr == null
    ? undefined
    : `sudo ufw allow from ${networkOf(first.cidr)} to any port ${port} proto tcp`;
}
