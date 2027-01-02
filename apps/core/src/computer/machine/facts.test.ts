// What this computer says it is, from the files Linux keeps of it, with parts of them missing.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished, test } from "vitest";
import { coresIn, cpuName, pciName, readFacts, systemIn } from "./facts.ts";

test("names are those on the box", () => {
  assert.equal(
    cpuName("11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40GHz"),
    "Intel Core i5-1135G7",
  );
  assert.equal(
    cpuName("AMD Ryzen 7 5800X 8-Core Processor"),
    "AMD Ryzen 7 5800X",
  );
  assert.equal(
    cpuName("AMD Ryzen 7 7840U w/ Radeon 780M Graphics"),
    "AMD Ryzen 7 7840U w/ Radeon 780M Graphics",
  );
  const list =
    "# PCI\n\n1002  AMD\n\t9a68  Another\n8086  Intel Corporation\n\t1234  Plain\n\t9a68  TigerLake [UHD Graphics]\n\t\t1 2  Board\n9999  Last\n";
  assert.equal(pciName(list, "intel", "9a68"), "UHD Graphics");
  assert.equal(pciName(list, "intel", "1234"), "Plain");
  assert.equal(pciName(list, "intel", "ffff"), undefined);
  assert.equal(pciName("", "amd", "9a68"), undefined);
});

test("the system says what it is and what it is like", () => {
  assert.deepEqual(
    systemIn(
      'NAME="Fine"\nPRETTY_NAME="Fine Linux 4"\nID=fine\nID_LIKE="arch x"',
    ),
    { id: "fine", name: "Fine Linux 4", like: ["arch", "x"] },
  );
  assert.equal(
    coresIn(
      "physical id\t: 0\ncore id\t\t: 0\n\nphysical id\t: 0\ncore id\t\t: 0\n\nphysical id\t: 1\ncore id\t\t: 0\n",
    ),
    2,
  );
});

test("what a system does not tell is left out, and a card with its own memory comes first", async () => {
  const root = await mkdtemp(join(tmpdir(), "ws-facts-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const bare = await readFacts(root);
  assert.deepEqual(bare.cards, []);
  assert.equal(bare.swap, undefined);
  assert.equal(bare.cpu.cores, undefined);
  assert.equal(bare.cpu.maxGhz, undefined);
  assert.ok(bare.memory > 0 && bare.cpu.threads > 0 && bare.os.name !== "");

  const put = async (path: string, text: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  };
  await put("proc/meminfo", "MemTotal: 9 kB\nSwapTotal:       2048 kB\n");
  await put(
    "sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq",
    "4500000\n",
  );
  await put("sys/class/drm/card0/device/vendor", "0x8086\n");
  await put("sys/class/drm/card0/device/device", "0x9a68\n");
  await put("sys/class/drm/card1/device/vendor", "0x1002\n");
  await put("sys/class/drm/card1/device/mem_info_vram_total", "8589934592\n");
  await put("sys/class/drm/card2/device/vendor", "0x1af4\n");
  await put("sys/devices/system/memory/block_size_bytes", "8000000\n");
  await put("sys/devices/system/memory/memory0/state", "online\n");
  await put("sys/devices/system/memory/memory7/state", "online\n");
  const full = await readFacts(root);
  assert.equal(full.swap, 2048 * 1024);
  assert.equal(full.memory, 256 * 1024 ** 2);
  assert.equal(full.cpu.maxGhz, 4.5);
  assert.deepEqual(full.cards, [
    { maker: "amd", name: "AMD", memory: 8 * 1024 ** 3 },
    { maker: "intel", name: "Intel" },
  ]);
});
