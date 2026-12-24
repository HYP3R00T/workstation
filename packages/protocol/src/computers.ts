// Other computers of the owner's, reached by ssh, where heavy work can run.
import { z } from "zod";

/** `GET /api/computers`: a list of these. */
export const Computer = z.object({
  id: z.string(),
  name: z.string(),
  /** As ssh takes it: a name from its config or user@host, with :port where it is not the usual one. */
  address: z.string(),
  /** Where the files go there; without a leading / it is in the home folder. */
  folder: z.string(),
  on: z.boolean(),
  /** Where the address led when it was last switched on. */
  to: z.string(),
});

export type Computer = z.infer<typeof Computer>;

/** `POST /api/computers`. It starts switched off. */
export const AddComputer = z.object({
  name: z
    .string()
    .trim()
    .regex(
      /^[\w][\w .-]{0,39}$/,
      "Use letters, digits, spaces, dots or dashes.",
    ),
  address: z
    .string()
    .trim()
    .regex(
      /^(?:\w[\w.-]*@)?\w[\w.-]*(?::\d{1,5})?$/,
      "Write it as for ssh: a name, or user@host.",
    ),
  folder: z
    .string()
    .trim()
    .transform((path) => path.replace(/^~\//, "").replace(/\/+$/, ""))
    .pipe(
      z
        .string()
        .regex(/^[\w./][\w./-]*$/, "Use letters, digits, dots and dashes.")
        .refine((path) => !path.split("/").includes(".."), "Leave out the ..")
        .max(200),
    )
    .default("workstation-work"),
});

export type AddComputer = z.input<typeof AddComputer>;

/** `PATCH /api/computers/:id`. */
export const SwitchComputer = z.object({ on: z.boolean() });

export type SwitchComputer = z.infer<typeof SwitchComputer>;

/** `POST /api/computers/:id/check`: what it is, or why it cannot be used. */
export const ComputerCheck = z.object({ ok: z.boolean(), says: z.string() });

export type ComputerCheck = z.infer<typeof ComputerCheck>;
