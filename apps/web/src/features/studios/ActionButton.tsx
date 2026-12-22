// The button for a studio's action, on its screens: its own title and icon unless the screen gives others.
import type { StudioInfo } from "@workstation/protocol";
import type { ActionButtonProps } from "@workstation/studio-api";
import { Button } from "@workstation/ui";
import { type ReactNode, useState } from "react";
import { NamedIcon } from "@/components/NamedIcon.tsx";

export function ActionButton({
  studio,
  action,
  args,
  children,
  press,
}: ActionButtonProps & {
  studio: StudioInfo;
  press: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const found = studio.actions?.find((item) => item.name === action);
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={busy || found === undefined}
      onClick={() => {
        setBusy(true);
        void press(action, args).finally(() => setBusy(false));
      }}
    >
      {found?.icon === undefined ? null : <NamedIcon name={found.icon} />}
      {(children as ReactNode) ?? found?.title ?? action}
    </Button>
  );
}
