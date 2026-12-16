/** Lines longer than this are escaped but not parsed for bold/italic (keeps the regexes linear in practice). */
export const MAX_MARKUP_LINE = 2000;

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inline(line: string): string {
  if (line.length > MAX_MARKUP_LINE) return line;
  return line
    .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(?=\S)([^*\n]*?\S)\*/g, "<em>$1</em>");
}

/** Escapes all HTML, then supports only **bold**, *italic* (nestable) and newlines. */
export function renderRichText(text: string): string {
  return escapeHtml(text).split("\n").map(inline).join("<br>");
}
