/** The book id a note's frontmatter points at: a whole number above zero, or null. */
export function bookIdOf(frontmatter: unknown): number | null {
  if (typeof frontmatter !== "object" || frontmatter === null || Array.isArray(frontmatter)) return null;
  const id = (frontmatter as Record<string, unknown>).voxcarrel_book;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** A Markdown link that opens the book in the app. */
export function bookLink(book: { id: number; title: string }): string {
  const title = book.title.replace(/[\\[\]]/g, (c) => "\\" + c);
  return `[${title}](voxcarrel://book/${book.id})`;
}

/** The text as a blockquote, every line marked, followed by the book's title. */
export function quote(text: string, bookTitle: string): string {
  const lines = text.split(/\r\n|\r|\n/).map((l) => `> ${l}`);
  lines.push(`> (${bookTitle})`);
  return lines.join("\n");
}
