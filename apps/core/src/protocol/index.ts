import { z } from "zod";

export const Ping = z.object({
  type: z.literal("ping"),
  from: z.string(),
});

export type Ping = z.infer<typeof Ping>;
