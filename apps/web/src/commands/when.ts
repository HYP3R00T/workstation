// `when` clauses: a tiny expression language over context keys, as in VS Code, so a command or a key binding can say
// where it applies. It has no code in it, so it can live in JSON (user key rules, studio manifests) and be checked on load.
//
//   expression := or
//   or         := and ("||" and)*
//   and        := unary ("&&" unary)*
//   unary      := "!" unary | compare
//   compare    := primary (("==" | "!=") primary)?
//   primary    := key | 'string' | "string" | number | true | false | "(" or ")"
//
// A key is letters, digits, `_`, `.` and `-`, such as `focus` or `video.timelineFocus`. A missing key is undefined.

export type ContextValue = string | number | boolean | null | undefined;
export type Context = Readonly<Record<string, ContextValue>>;

export type When =
  | { kind: "key"; name: string }
  | { kind: "literal"; value: string | number | boolean }
  | { kind: "not"; operand: When }
  | { kind: "and" | "or"; left: When; right: When }
  | { kind: "eq" | "ne"; left: When; right: When };

export class WhenSyntaxError extends Error {
  constructor(source: string, position: number, problem: string) {
    super(`${problem} at ${position + 1} in "${source}"`);
    this.name = "WhenSyntaxError";
  }
}

type Token =
  | {
      type: "op";
      value: "!" | "&&" | "||" | "==" | "!=" | "(" | ")";
      at: number;
    }
  | { type: "key"; value: string; at: number }
  | { type: "literal"; value: string | number | boolean; at: number };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i] ?? "";
    if (/\s/.test(char)) {
      i++;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === "&&" || two === "||" || two === "==" || two === "!=") {
      tokens.push({ type: "op", value: two, at: i });
      i += 2;
      continue;
    }
    if (char === "!" || char === "(" || char === ")") {
      tokens.push({ type: "op", value: char, at: i });
      i++;
      continue;
    }
    if (char === "'" || char === '"') {
      const end = source.indexOf(char, i + 1);
      if (end === -1) throw new WhenSyntaxError(source, i, "Unclosed string");
      tokens.push({ type: "literal", value: source.slice(i + 1, end), at: i });
      i = end + 1;
      continue;
    }
    const word = /^[A-Za-z0-9_.-]+/.exec(source.slice(i))?.[0];
    if (word === undefined) {
      throw new WhenSyntaxError(source, i, `Unexpected "${char}"`);
    }
    if (word === "true" || word === "false") {
      tokens.push({ type: "literal", value: word === "true", at: i });
    } else if (/^-?\d+(\.\d+)?$/.test(word)) {
      tokens.push({ type: "literal", value: Number(word), at: i });
    } else {
      tokens.push({ type: "key", value: word, at: i });
    }
    i += word.length;
  }
  return tokens;
}

/** Parse a `when` clause. Throws `WhenSyntaxError` with the position of the problem. */
export function parseWhen(source: string): When {
  const tokens = tokenize(source);
  let index = 0;
  const peek = () => tokens[index];
  const isOp = (value: string) => {
    const token = peek();
    return token?.type === "op" && token.value === value;
  };
  const fail = (problem: string): never => {
    throw new WhenSyntaxError(source, peek()?.at ?? source.length, problem);
  };

  const primary = (): When => {
    const token = peek();
    if (token === undefined) return fail("Expected a key or a value");
    if (token.type === "op" && token.value === "(") {
      index++;
      const inner = or();
      if (!isOp(")")) fail('Expected ")"');
      index++;
      return inner;
    }
    if (token.type === "key") {
      index++;
      return { kind: "key", name: token.value };
    }
    if (token.type === "literal") {
      index++;
      return { kind: "literal", value: token.value };
    }
    return fail(`Unexpected "${token.value}"`);
  };
  const compare = (): When => {
    const left = primary();
    if (isOp("==") || isOp("!=")) {
      const kind = isOp("==") ? "eq" : "ne";
      index++;
      return { kind, left, right: primary() };
    }
    return left;
  };
  const unary = (): When => {
    if (isOp("!")) {
      index++;
      return { kind: "not", operand: unary() };
    }
    return compare();
  };
  const and = (): When => {
    let left = unary();
    while (isOp("&&")) {
      index++;
      left = { kind: "and", left, right: unary() };
    }
    return left;
  };
  const or = (): When => {
    let left = and();
    while (isOp("||")) {
      index++;
      left = { kind: "or", left, right: and() };
    }
    return left;
  };

  if (tokens.length === 0) fail("Empty clause");
  const tree = or();
  if (index < tokens.length) fail("Unexpected text");
  return tree;
}

function value(node: When, context: Context): ContextValue {
  switch (node.kind) {
    case "key":
      return context[node.name];
    case "literal":
      return node.value;
    default:
      return evaluate(node, context);
  }
}

/** Evaluate a parsed clause. A key alone is true when its value is truthy. */
export function evaluate(node: When, context: Context): boolean {
  switch (node.kind) {
    case "key":
    case "literal":
      return Boolean(value(node, context));
    case "not":
      return !evaluate(node.operand, context);
    case "and":
      return evaluate(node.left, context) && evaluate(node.right, context);
    case "or":
      return evaluate(node.left, context) || evaluate(node.right, context);
    case "eq":
      return value(node.left, context) === value(node.right, context);
    case "ne":
      return value(node.left, context) !== value(node.right, context);
  }
}

const parsed = new Map<string, When>();

/** Whether a clause holds; no clause always holds. Parsed clauses are cached. */
export function holds(when: string | undefined, context: Context): boolean {
  if (when === undefined || when.trim() === "") return true;
  let tree = parsed.get(when);
  if (tree === undefined) {
    tree = parseWhen(when);
    parsed.set(when, tree);
  }
  return evaluate(tree, context);
}

/** The clauses joined by `&&` at the top: a rule with more of them is more specific. */
export function conjuncts(when: string | undefined): When[] {
  if (when === undefined || when.trim() === "") return [];
  const out: When[] = [];
  const walk = (node: When) => {
    if (node.kind === "and") {
      walk(node.left);
      walk(node.right);
    } else out.push(node);
  };
  walk(parseWhen(when));
  return out;
}

/** How specific a clause is, for choosing between bindings: the number of top-level `&&` parts. */
export function specificity(when: string | undefined): number {
  return conjuncts(when).length;
}

/**
 * False only when two clauses can never hold together, such as `focus == 'chat'` and `focus == 'list'`, or `a`
 * and `!a`. Used to warn about key conflicts: two bindings of one key conflict only if they can apply at once.
 */
export function canOverlap(
  a: string | undefined,
  b: string | undefined,
): boolean {
  const facts = new Map<string, { equals?: ContextValue; truthy?: boolean }>();
  const learn = (node: When): boolean => {
    let name: string | undefined;
    let fact: { equals?: ContextValue; truthy?: boolean } | undefined;
    if (node.kind === "key") {
      name = node.name;
      fact = { truthy: true };
    } else if (node.kind === "not" && node.operand.kind === "key") {
      name = node.operand.name;
      fact = { truthy: false };
    } else if (
      node.kind === "eq" &&
      node.left.kind === "key" &&
      node.right.kind === "literal"
    ) {
      name = node.left.name;
      fact = { equals: node.right.value };
    }
    if (name === undefined || fact === undefined) return true;
    const known = facts.get(name);
    if (known === undefined) {
      facts.set(name, fact);
      return true;
    }
    if (
      fact.equals !== undefined &&
      known.equals !== undefined &&
      fact.equals !== known.equals
    ) {
      return false;
    }
    if (
      fact.truthy !== undefined &&
      known.truthy !== undefined &&
      fact.truthy !== known.truthy
    ) {
      return false;
    }
    if (fact.truthy === false && known.equals !== undefined && known.equals) {
      return false;
    }
    if (known.truthy === false && fact.equals !== undefined && fact.equals) {
      return false;
    }
    return true;
  };
  for (const node of [...conjuncts(a), ...conjuncts(b)]) {
    if (!learn(node)) return false;
  }
  return true;
}
