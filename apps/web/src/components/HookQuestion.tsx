// What a hook asks about a message before it goes out, wherever it is sent from: yes sends it as it is.
import { DialogShell } from "@workstation/ui";
import { useEffect, useState } from "react";
import { hookQuestions } from "@/lib/api.ts";

export function HookQuestion() {
  const [asked, setAsked] = useState<{
    why: string;
    answer: (yes: boolean) => void;
  }>();
  useEffect(() => {
    hookQuestions.ask = (why) =>
      new Promise((resolve) =>
        setAsked((before) => {
          before?.answer(false);
          return { why, answer: resolve };
        }),
      );
    return () => {
      hookQuestions.ask = async () => false;
    };
  }, []);
  const settle = (yes: boolean) => {
    asked?.answer(yes);
    setAsked(undefined);
  };
  return (
    <DialogShell
      open={asked !== undefined}
      onClose={() => settle(false)}
      size="sm"
      title="Send it?"
      description={asked?.why ?? ""}
      submitLabel="Send"
      onSubmit={() => settle(true)}
    />
  );
}
