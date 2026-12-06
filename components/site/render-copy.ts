import { createElement, type ReactNode } from "react";

// One shared renderer for frozen copy that carries inline markdown links,
// `[label](/path/)` or `[label](https://…)`. The label renders verbatim as a
// real anchor; the raw bracket syntax never leaks into visible text.
// Native pages pipe heroText, section bodies, item bodies and FAQ answers
// through renderCopy so the site has exactly one link transform.

const MARKDOWN_LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const EXTERNAL_HREF = /^https:\/\//i;

export function renderCopy(text: string | null | undefined): ReactNode[] {
  const value = String(text ?? "");
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  let match: RegExpExecArray | null = null;
  MARKDOWN_LINK.lastIndex = 0;
  while ((match = MARKDOWN_LINK.exec(value)) !== null) {
    const index = match.index;
    if (index > cursor) {
      nodes.push(value.slice(cursor, index));
    }
    const href = match[2];
    nodes.push(
      createElement(
        "a",
        {
          key,
          href,
          className: "text-foreground underline underline-offset-2",
          ...(EXTERNAL_HREF.test(href) ? { rel: "nofollow noopener" } : {}),
        },
        match[1],
      ),
    );
    key += 1;
    cursor = index + match[0].length;
  }
  if (cursor < value.length) {
    nodes.push(value.slice(cursor));
  }
  return nodes;
}
