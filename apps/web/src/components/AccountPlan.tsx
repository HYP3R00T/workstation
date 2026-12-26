// The plan of a Claude account, before its name. Its letters are all as wide, so the names under each other line up.
import type { ClaudeCodeAccount } from "@workstation/protocol";

export const AccountPlan = ({
  account: { signedIn, plan },
}: {
  account: ClaudeCodeAccount;
}) => (
  <span className="min-w-[3ch] shrink-0 font-mono font-normal text-muted-foreground text-xs">
    {/* Without a plan it pays by use, with a key. */}
    {signedIn ? (plan ?? "api") : null}
  </span>
);
