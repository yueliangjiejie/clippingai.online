import type { ReactNode } from "react";

const MARKDOWN_LINK = /\[([^\]]{1,200})\]\(([^)\s]+)\)/g;

export function renderCopy(text: string): ReactNode {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  MARKDOWN_LINK.lastIndex = 0;
  while ((match = MARKDOWN_LINK.exec(text)) !== null) {
    if (match.index > cursor) {
      nodes.push(text.slice(cursor, match.index));
    }
    const label = match[1];
    const href = match[2];
    const external = !href.startsWith("/") && !href.startsWith("#");
    nodes.push(
      <a key={key++} href={href} {...(external ? { rel: "nofollow noopener" } : {})}>
        {label}
      </a>
    );
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes.length === 1 ? nodes[0] : nodes;
}
