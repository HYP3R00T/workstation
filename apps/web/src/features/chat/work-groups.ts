// Which parts of an agent's turn fold into one "Worked" row: each run of work (thoughts and tool calls) between two
// pieces of words. A lone piece of work stays as it is, and words, errors and handoff cards stay outside.

export type Folded<P> =
  | { kind: "part"; part: P }
  | { kind: "group"; parts: P[] };

export function foldWork<P extends { work?: unknown }>(
  parts: readonly P[],
): Folded<P>[] {
  const out: Folded<P>[] = [];
  let run: P[] = [];
  const close = () => {
    if (run.length === 1 && run[0] !== undefined)
      out.push({ kind: "part", part: run[0] });
    else if (run.length > 1) out.push({ kind: "group", parts: run });
    run = [];
  };
  for (const part of parts) {
    if (part.work !== undefined) {
      run.push(part);
      continue;
    }
    close();
    out.push({ kind: "part", part });
  }
  close();
  return out;
}
