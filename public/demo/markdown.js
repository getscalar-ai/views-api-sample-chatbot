// A small markdown renderer with no dependencies, for showing the answers as text. Your chat already renders its
// answers its own way. Not part of the Views API integration.
//
// It handles headings, paragraphs, bold, italics, inline code, links, lists, tables, block quotes, code blocks and
// horizontal rules: enough for the answers in answers/.

import { esc } from "./ui.js";

const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s+/;
/** A line that starts a block other than a paragraph. */
const BLOCK_START = /^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s+|\s*\|)/;
/** A figure: digits with signs, currency and separators, and no words ("$2,700.34", "+4", "2.00%"; not "15 years"). */
const FIGURE = /^[^\p{L}]*\d[^\p{L}]*$/u;

/** @param {string} src  Markdown. @returns {string} HTML. */
export function markdown(src) {
  const lines = src.replace(/\r/g, "").split("\n");
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.startsWith("```")) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++; // the closing ```
      out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      // "#" becomes <h3>: the chat's own headings are above it.
      const level = Math.min(6, heading[1].length + 2);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i++;
      continue;
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    const isTable = /^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "");
    if (isTable) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(table(head, rows));
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const tag = /^\s*\d/.test(line) ? "ol" : "ul";
      const items = [];
      for (; i < lines.length && LIST_ITEM.test(lines[i]); i++) items.push(lines[i].replace(LIST_ITEM, ""));
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
      continue;
    }

    if (line.startsWith(">")) {
      const quote = [];
      for (; i < lines.length && lines[i].startsWith(">"); i++) quote.push(lines[i].replace(/^>\s?/, ""));
      out.push(`<blockquote>${inline(quote.join(" "))}</blockquote>`);
      continue;
    }

    const paragraph = [];
    for (; i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i]); i++) paragraph.push(lines[i]);
    if (!paragraph.length) paragraph.push(lines[i++]); // a line that looked like a block but wasn't one
    out.push(`<p>${inline(paragraph.join(" "))}</p>`);
  }

  return out.join("");
}

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

function table(head, rows) {
  // A column of figures is right-aligned, so the figures line up to be compared.
  const isFigureColumn = head.map(
    (_, c) => rows.length > 0 && rows.every((r) => !r[c] || r[c] === "—" || FIGURE.test(r[c])) && rows.some((r) => FIGURE.test(r[c] ?? "")),
  );
  const cell = (tag, text, c) => `<${tag}${isFigureColumn[c] ? ' class="num"' : ""}>${inline(text ?? "")}</${tag}>`;
  const headRow = `<tr>${head.map((h, c) => cell("th", h, c)).join("")}</tr>`;
  const bodyRows = rows.map((r) => `<tr>${head.map((_, c) => cell("td", r[c], c)).join("")}</tr>`).join("");
  return `<div class="table"><table><thead>${headRow}</thead><tbody>${bodyRows}</tbody></table></div>`;
}
