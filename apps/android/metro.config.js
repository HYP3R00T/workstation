const { join } = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const protocol = join(__dirname, "../../packages/protocol/src");

// Core's own names and version. Its schemas are only types here, so none of it brings Zod along.
config.watchFolders = [...(config.watchFolders ?? []), protocol];
const { resolveRequest } = config.resolver;
config.resolver.resolveRequest = (context, name, platform) =>
  name === "@workstation/protocol/names"
    ? { type: "sourceFile", filePath: join(protocol, "names.ts") }
    : (resolveRequest ?? context.resolveRequest)(context, name, platform);

module.exports = config;
