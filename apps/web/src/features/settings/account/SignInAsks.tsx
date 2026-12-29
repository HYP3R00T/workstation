// Browsers that ask to be signed in, over the page of a window that may allow it. Not a dialog: it comes unasked, so it
// takes no focus and no key, and what is being typed cannot say yes.
import { Button } from "@workstation/ui";
import { call } from "@/lib/api.ts";
import { NAME } from "@/lib/workstation-dev.ts";
import { useSignInAsks } from "@/state/core/sign-ins.ts";
import { notify } from "@/state/news/notice.ts";
import { codeInTwo, shortClient } from "./format.ts";

const settle = async (method: "POST" | "DELETE", path: string) => {
  const problem = await call(method, `/api/sign-in-asks/${path}`);
  if (problem !== undefined) notify({ text: problem, isError: true });
};

export function SignInAsks() {
  const asks = useSignInAsks();
  return (
    <section
      aria-live="polite"
      aria-label="Browsers that ask to sign in"
      className="pointer-events-none fixed right-4 bottom-10 z-60 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {asks.map(({ id, code, client, home }) => (
        <div
          key={id}
          className="pointer-events-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10"
        >
          <p className="font-medium">
            {shortClient({ client })}
            {home ? " on your home network" : ""} asks to sign in to {NAME}
          </p>
          <p className="my-2 font-mono text-2xl font-semibold tracking-wider">
            {codeInTwo(code)}
          </p>
          <p className="mb-3 text-muted-foreground">
            Allow it only if you just asked, and your browser shows this code.
            It can then do all that you can here.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void settle("DELETE", id)}
            >
              Refuse
            </Button>
            <Button
              size="sm"
              onClick={() => void settle("POST", `${id}/allow`)}
            >
              Allow
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}
