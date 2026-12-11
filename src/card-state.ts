import type { Found } from "./finder";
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
  return `This needs VoxCarrel 1.0.2 or later. This Mac has ${version}.`;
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
