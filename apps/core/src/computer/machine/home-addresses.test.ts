// Which addresses are the home network's, and the firewall's command for that network alone.
import assert from "node:assert/strict";
import type { NetworkInterfaceInfo } from "node:os";
import { test } from "vitest";
import { firewallCommand, homeAddresses } from "./home-addresses.ts";

const at = (cidr: string, internal = false): NetworkInterfaceInfo[] => [
  {
    address: cidr.split("/")[0] ?? "",
    cidr,
    netmask: "",
    mac: "",
    family: "IPv4",
    internal,
  },
];
const HERE = {
  lo: at("127.0.0.1/8", true),
  docker0: at("172.17.0.1/16"),
  tailscale0: at("100.64.0.10/32"),
  wg0: at("10.2.0.2/32"),
  wlan0: at("192.168.5.130/22"),
};

test("only a home network's address is given out", () => {
  assert.deepEqual(homeAddresses(HERE), ["192.168.5.130"]);
  assert.deepEqual(homeAddresses({ eth0: at("84.1.2.3/24") }), []);
});

test("the firewall is opened to this network and this port alone, and only when it is on", () => {
  const files =
    (conf: string, rules = "") =>
    (path: string) =>
      path.endsWith("ufw.conf") ? conf : rules;
  const on = "# note\nENABLED=yes\n";
  assert.equal(
    firewallCommand(7443, HERE, files(on)),
    "sudo ufw allow from 192.168.4.0/22 to any port 7443 proto tcp",
  );
  assert.equal(firewallCommand(7443, HERE, files("ENABLED=no")), undefined);
  assert.equal(firewallCommand(7443, HERE, files("")), undefined);
  assert.equal(
    firewallCommand(
      7443,
      HERE,
      files(on, "### tuple ### allow tcp 7443 0.0.0.0/0 any 192.168.4.0/22 in"),
    ),
    undefined,
  );
});
