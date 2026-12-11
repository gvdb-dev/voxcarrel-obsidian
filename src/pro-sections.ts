import { problem } from "./card-state";
import type { Book, Highlight, Hit, Library } from "./library";
import { quote } from "./note";

/** The fewest letters (after trimming) a search needs before the app is asked. */
export const MIN_QUERY = 2;
export const NO_TRANSCRIPTS_SENTENCE = "Transcripts are not shared with other programs (VoxCarrel, Settings).";

/** An answer, or one plain sentence saying why there is none. */
export type Answer<T> = { ok: true; value: T } | { ok: false; sentence: string };

export interface ProPlan {
  kind: "pro";
  highlights: Answer<Highlight[]>;
  upNext: Answer<Book | null>;
  /** Small type under the search box, or null. */
  smallPrint: string | null;
  /** Null value: the query was too short, nothing was asked. */
  search(query: string): Promise<Answer<Hit[] | null>>;
}

export type ProSections = { kind: "locked" } | ProPlan;

/** The trimmed query when it is long enough to ask, else null. */
export function searchable(query: string): string | null {
  const q = query.trim();
  return q.length >= MIN_QUERY ? q : null;
}

/** The text to put in the note for a highlight. */
export function insertion(text: string, bookTitle: string): string {
  return quote(text, bookTitle);
}

/**
 * The text to put at the cursor: the quote on lines of its own, with a blank line before it unless the cursor is
 * on an empty line, and a blank line after it when more text follows on the cursor's line (so it stays out of the quote).
 */
export function textToInsert(quoted: string, before: string, after: string): string {
  const lead = before === "" && after === "" ? "" : "\n\n";
  const tail = after === "" ? "\n" : "\n\n";
  return lead + quoted + tail;
}

/** One plain sentence for any error from a Pro call. */
export function sentenceOf(e: unknown): string {
  const p = problem(e);
  return p.kind === "problem" || p.kind === "no-library" ? p.sentence : "Something went wrong.";
}

async function answer<T>(ask: () => Promise<T>): Promise<Answer<T>> {
  try {
    return { ok: true, value: await ask() };
  } catch (e) {
    return { ok: false, sentence: sentenceOf(e) };
  }
}

/** What to draw in the Pro part of the card. Without Pro the library is not asked at all. */
export async function proSections(
  state: { book: Book; pro: boolean; transcripts: boolean },
  library: Library,
): Promise<ProSections> {
  if (!state.pro) return { kind: "locked" };
  const { book, transcripts } = state;
  const [highlights, upNext] = await Promise.all([
    answer(() => library.highlights(book.id)),
    answer(() => library.upNext(book)),
  ]);
  return {
    kind: "pro",
    highlights,
    upNext,
    smallPrint: transcripts ? null : NO_TRANSCRIPTS_SENTENCE,
    search: async (query) => {
      const q = searchable(query);
      if (q === null) return { ok: true, value: null };
      return answer(() => library.searchInBook(book.id, q, transcripts));
    },
  };
}
