// What Markdown needs to show maths, loaded with the first answer that has some.
import "katex/dist/katex.min.css";
import type { Options } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

type Plugins = NonNullable<Options["remarkPlugins"]>;

export const remarkMaths: Plugins = [
  [remarkMath, { singleDollarTextMath: false }],
];
export const rehypeMaths: Plugins = [
  [rehypeKatex, { errorColor: "currentColor" }],
];
