import { MIN_VERSION, type Found } from "./finder";
import { HelperError } from "./helper";
import type { Book, Library } from "./library";
import { bookIdOf } from "./note";

export type CardState =
  | { kind: "no-app" }
  | { kind: "too-old"; version: string }
  | { kind: "no-library"; sentence: string }
  | { kind: "unlinked" }
  | { kind: "not-here"; id: number }
  | { kind: "problem"; sentence: string }
  | { kind: "book"; book: Book; pro: boolean; transcripts: boolean };

export const NO_APP_SENTENCE = "VoxCarrel is not on this Mac.";
export const NO_LIBRARY_SENTENCE = "VoxCarrel has no library chosen yet. Open VoxCarrel and choose one.";

export function tooOldSentence(version: string): string {
  return `This needs VoxCarrel ${MIN_VERSION} or later. This Mac has ${version}.`;
}

/** The address that opens a book in the app. Built from the number only. */
export function bookUrl(id: number): string {
  return `voxcarrel://book/${Math.trunc(Number(id))}`;
}

export function problem(e: unknown): CardState {
  if (e instanceof HelperError) {
    if (e.code === "no_library") return { kind: "no-library", sentence: e.message };
    if (e.code === "timeout") return { kind: "problem", sentence: "VoxCarrel did not answer in time." };
    if (e.code === "died" || e.code === "nonsense") {
      return { kind: "problem", sentence: "VoxCarrel's helper stopped unexpectedly." };
    }
    return { kind: "problem", sentence: e.message };
  }
  return { kind: "problem", sentence: e instanceof Error && e.message !== "" ? e.message : "Something went wrong." };
}

/** True for a file the plugin may read and write front matter in: a Markdown note. */
export function isNote(file: { extension: string } | null): boolean {
  return file !== null && file.extension === "md";
}

/** What the card shows for a note: its path and the book it points at. Equal keys need no redraw. */
export function cardKey(path: string, frontmatter: unknown): string {
  return JSON.stringify([path, bookIdOf(frontmatter)]);
}

/** One plain sentence for any error from a Pro call. */
export function sentenceOf(e: unknown): string {
  const p = problem(e);
  return p.kind === "problem" || p.kind === "no-library" ? p.sentence : "Something went wrong.";
}

/** True when a later metadata change should try again: the lookup failed or the app was not ready, so the card may now differ. */
export function retryable(state: CardState): boolean {
  return state.kind === "problem" || state.kind === "no-library" || state.kind === "no-app" || state.kind === "too-old";
}

/** What the card should show for the note in front. */
export async function cardState(found: Found, library: Library | null, frontmatter: unknown): Promise<CardState> {
  if (found.kind === "missing") return { kind: "no-app" };
  if (found.kind === "too-old") return { kind: "too-old", version: found.version };
  if (library === null) return { kind: "no-app" };
  const id = bookIdOf(frontmatter);
  if (id === null) return { kind: "unlinked" };
  try {
    const status = await library.status();
    if (!status.library) return { kind: "no-library", sentence: NO_LIBRARY_SENTENCE };
    const book = await library.book(id);
    if (book === null) return { kind: "not-here", id };
    return { kind: "book", book, pro: status.pro, transcripts: status.transcripts };
  } catch (e) {
    return problem(e);
  }
}

/** The status as the card shows it: the app's own word, starting with a capital ("in progress" is "In progress"). */
export function statusText(status: string): string {
  const t = status.trim();
  return t === "" ? "" : t.charAt(0).toUpperCase() + t.slice(1);
}

/** The rating as the card shows it. */
export function ratingText(rating: number): string {
  return `Rating: ${rating} of 5`;
}
