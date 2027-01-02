// The programs agents can run on. The model of a conversation says which answers in it.
import { z } from "zod";

export const RunsOn = z.enum(["claude-code", "pi"]);

export type RunsOn = z.infer<typeof RunsOn>;
