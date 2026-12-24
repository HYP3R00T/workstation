// Lets Node's test runner resolve `@/…` the way Vite does, so tested files import like every other.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@/")
        ? new URL(`./src/${specifier.slice(2)}`, import.meta.url).href
        : specifier,
      context,
    ),
});
