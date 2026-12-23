// Search by meaning: the owner's switch gets the file it needs, or takes it away.
import type { MeaningSearch } from "@workstation/protocol";
import { ErrorLine, SettingsRow, Switch } from "@workstation/ui";
import { useEffect, useState } from "react";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

export function MeaningRow() {
  const [getting, setGetting] = useState(false);
  const { value, reload } = useFetched<MeaningSearch>(
    "/api/search/meaning",
    getting ? 500 : 0,
  );
  const [problem, setProblem] = useState<string>();
  const on = value?.getting !== undefined;
  useEffect(() => setGetting(on), [on]);
  if (value === undefined) return null;
  const size = `${Math.round(value.bytes / 1e6)} MB`;
  const said = problem ?? value.problem;
  return (
    <SettingsRow
      label="Search by meaning"
      htmlFor="search-meaning"
      info={`Finds what is about the same in other words. English only. Gets ${size} from huggingface.co once (potion-base-8M, MIT); searching stays on this computer.`}
      hint={
        said !== undefined ? (
          <ErrorLine>{said}</ErrorLine>
        ) : value.getting !== undefined ? (
          `${Math.round(value.getting * 100)}% of ${size}`
        ) : undefined
      }
    >
      <Switch
        id="search-meaning"
        checked={value.on || on}
        onCheckedChange={async (next) => {
          setProblem(await call("PUT", "/api/search/meaning", { on: next }));
          reload();
        }}
      />
    </SettingsRow>
  );
}
