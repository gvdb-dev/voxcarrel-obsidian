/** The book id a note's frontmatter points at: a whole number above zero, or the same written as text ("12"), or null. */
export function bookIdOf(frontmatter: unknown): number | null {
  if (typeof frontmatter !== "object" || frontmatter === null || Array.isArray(frontmatter)) return null;
  const kept = (frontmatter as Record<string, unknown>).voxcarrel_book;
  const id = typeof kept === "string" && /^\s*[0-9]{1,15}\s*$/.test(kept) ? Number(kept.trim()) : kept;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Line breaks (with the space around them) become one space, so a title stays on one line. */
function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ");
}

/** A Markdown link that opens the book in the app. */
export function bookLink(book: { id: number; title: string }): string {
  const title = oneLine(book.title).replace(/[\\[\]`]/g, (c) => "\\" + c);
  return `[${title}](voxcarrel://book/${book.id})`;
}

/** The text as a blockquote, every line marked, followed by the book's title. */
export function quote(text: string, bookTitle: string): string {
  const lines = text.split(/\r\n|\r|\n/).map((l) => `> ${l}`);
  lines.push(`> (${oneLine(bookTitle)})`);
  return lines.join("\n");
}
