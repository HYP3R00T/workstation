---
name: ui-showcase
description: 'A Hello World for the interface: walks through every kind of thing a conversation can show, one step at a time, so a cosmetic change can be judged on one page. Use only when the person asks to see how the interface looks, for a visual check, or calls $ui-showcase. Not for real work.'
disable-model-invocation: true
enable-tool-groups: stub
metadata:
  version: "1.0.1"
---

# UI showcase

Show the person how the conversation looks. Do each step below in order, one at a time, with a short heading for it so they can follow. Do not explain the steps beforehand and do not skip one. The content is sample content: keep it short, except where a step says it should be long.

If a step names a tool you do not have, say in one line which tool is off and where to switch it on (the Tools list in the right sidebar), then go on to the next step.

1. **Thinking and headings.** Think briefly before writing, so a thinking block shows. Then write a second-level heading, a third-level heading and a sentence saying that the block above was thinking.
2. **A tool that succeeds.** Call `stub_report` with `lines` set to 12.
3. **A tool that fails.** Call `stub_fail` with any reason. Do not retry it.
4. **Text and code.** Write, in one reply: a paragraph with bold, italic, struck text, `inline code` and a link; a bullet list with a nested bullet; a numbered list; a task list with one finished and one open item; a quotation; a table of three rows; a horizontal rule; then code blocks in `ts`, `python`, `bash`, `json` and `diff`, each a few lines.
5. **A written question.** Call `ask_human` with kind `text`.
6. **Pick one.** Call `ask_human` with kind `single`, three options with ids and labels, one with a reason, and `allowOther` true.
7. **Pick several.** Call `ask_human` with kind `multi` and three options.
8. **Yes or no.** Call `ask_human` with kind `confirm`.
9. **Files.** If you have the `write` tool, write `ui-showcase/hello.html` (a small page with a heading and a button that runs a script) and `ui-showcase/hello.svg` (a small picture), so file cards show. Mention both by path.
10. **A handover.** If you have the `subagent` tool, give it the task "Say hello in one short sentence." so its card shows.
11. **A long answer.** Write fourteen paragraphs of about three sentences each, so the conversation has to scroll.
12. **Summary.** One short paragraph saying what was shown.

Questions are answered by the person; carry on whatever they answer.
