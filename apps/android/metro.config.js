const { join } = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const protocol = join(__dirname, "../../packages/protocol/src");

// Core's own names and version, and the link in its QR code. Its schemas are only types here, so none of it brings Zod
// along.
const OURS = {
  "@workstation/protocol/names": "names.ts",
  "@workstation/protocol/connect-link": "access/connect-link.ts",
};
config.watchFolders = [...(config.watchFolders ?? []), protocol];
const { resolveRequest } = config.resolver;
config.resolver.resolveRequest = (context, name, platform) =>
  name in OURS
    ? { type: "sourceFile", filePath: join(protocol, OURS[name]) }
    : (resolveRequest ?? context.resolveRequest)(context, name, platform);

module.exports = config;
