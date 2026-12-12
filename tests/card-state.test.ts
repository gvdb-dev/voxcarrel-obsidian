import { describe, expect, it, vi } from "vitest";
import { bookUrl, cardKey, cardState, isNote, ratingText, retryable, statusText, sentenceOf, tooOldSentence } from "../src/card-state";
import { HelperError } from "../src/helper";
import type { Book, Library, Status } from "../src/library";
import type { Found } from "../src/finder";

const ok: Found = { kind: "ok", app: "/A", helper: "/A/h", version: "1.0.2" };
const book: Book = { id: 12, title: "Dune", authors: ["Frank Herbert"], status: "reading", ownedAs: ["Audiobook"] };
const status = (over: Partial<Status> = {}): Status => ({
  api: 1,
  version: "1.0.2",
  pro: false,
  transcripts: false,
  library: true,
  ...over,
});

function fake(parts: { status?: () => Promise<Status>; book?: () => Promise<Book | null> }) {
  const s = vi.fn(parts.status ?? (async () => status()));
  const b = vi.fn(parts.book ?? (async () => book));
  return { lib: { status: s, book: b } as unknown as Library, s, b };
}

describe("cardState", () => {
  it("no-app when the app is missing", async () => {
    expect(await cardState({ kind: "missing" }, null, {})).toEqual({ kind: "no-app" });
  });

  it("too-old carries the version", async () => {
    expect(await cardState({ kind: "too-old", version: "1.0.0" }, null, {})).toEqual({ kind: "too-old", version: "1.0.0" });
  });

  it("unlinked when the note has no book, and the library is not asked", async () => {
    const f = fake({});
    expect(await cardState(ok, f.lib, {})).toEqual({ kind: "unlinked" });
    expect(await cardState(ok, f.lib, { voxcarrel_book: "twelve" })).toEqual({ kind: "unlinked" });
    expect(f.s).not.toHaveBeenCalled();
    expect(f.b).not.toHaveBeenCalled();
  });

  it("no-library when status says no library", async () => {
    const f = fake({ status: async () => status({ library: false }) });
    expect(await cardState(ok, f.lib, { voxcarrel_book: 12 })).toEqual({
      kind: "no-library",
      sentence: "VoxCarrel has no library chosen yet. Open VoxCarrel and choose one.",
    });
    expect(f.b).not.toHaveBeenCalled();
  });

  it("no-library with the error's own message when the book call says so", async () => {
    const f = fake({ book: async () => { throw new HelperError("No library is open.", "no_library"); } });
    expect(await cardState(ok, f.lib, { voxcarrel_book: 12 })).toEqual({ kind: "no-library", sentence: "No library is open." });
  });

  it("not-here when the book is not in the library", async () => {
    const f = fake({ book: async () => null });
    expect(await cardState(ok, f.lib, { voxcarrel_book: 12 })).toEqual({ kind: "not-here", id: 12 });
  });

  it("book with pro and transcripts from status", async () => {
    const f = fake({ status: async () => status({ pro: true, transcripts: true }) });
    expect(await cardState(ok, f.lib, { voxcarrel_book: 12 })).toEqual({ kind: "book", book, pro: true, transcripts: true });
  });

  it("problem for a timeout", async () => {
    const f = fake({ book: async () => { throw new HelperError("The VoxCarrel helper took too long.", "timeout"); } });
    expect(await cardState(ok, f.lib, { voxcarrel_book: 12 })).toEqual({ kind: "problem", sentence: "VoxCarrel did not answer in time." });
  });

  it("problem for died and nonsense, from either call", async () => {
    for (const code of ["died", "nonsense"] as const) {
      const f = fake({ status: async () => { throw new HelperError("x", code); } });
      expect(await cardState(ok, f.lib, { voxcarrel_book: 12 })).toEqual({
        kind: "problem",
        sentence: "VoxCarrel's helper stopped unexpectedly.",
      });
    }
  });

  it("problem with the error's message for other errors", async () => {
    const f = fake({ book: async () => { throw new HelperError("Bad thing.", "bad_request"); } });
    expect(await cardState(ok, f.lib, { voxcarrel_book: 12 })).toEqual({ kind: "problem", sentence: "Bad thing." });
  });
});

describe("bookUrl", () => {
  it("is built from the number only", () => {
    expect(bookUrl(12)).toBe("voxcarrel://book/12");
  });
});

describe("isNote", () => {
  it("is true only for markdown files", () => {
    expect(isNote({ extension: "md" })).toBe(true);
    for (const extension of ["pdf", "png", "canvas", "base", ""]) expect(isNote({ extension })).toBe(false);
    expect(isNote(null)).toBe(false);
  });
});

describe("cardKey", () => {
  const same = (a: string, af: unknown, b: string, bf: unknown) => cardKey(a, af) === cardKey(b, bf);
  it("is the same for the same path and book, whatever else changes", () => {
    expect(same("a.md", { voxcarrel_book: 3 }, "a.md", { voxcarrel_book: 3, tags: ["x"] })).toBe(true);
    expect(same("a.md", undefined, "a.md", {})).toBe(true);
  });
  it("differs when the book changes, goes or arrives, or the path changes", () => {
    expect(same("a.md", { voxcarrel_book: 3 }, "a.md", { voxcarrel_book: 4 })).toBe(false);
    expect(same("a.md", { voxcarrel_book: 3 }, "a.md", {})).toBe(false);
    expect(same("a.md", {}, "a.md", { voxcarrel_book: 3 })).toBe(false);
    expect(same("a.md", { voxcarrel_book: 3 }, "b.md", { voxcarrel_book: 3 })).toBe(false);
  });
});

describe("tooOldSentence", () => {
  it("names the version needed and the one found", () => {
    expect(tooOldSentence("1.0.0")).toBe("This needs VoxCarrel 1.0.2 or later. This Mac has 1.0.0.");
  });
});

describe("sentenceOf", () => {
  it("gives one plain sentence for any error", () => {
    expect(sentenceOf(new HelperError("x", "timeout"))).toBe("VoxCarrel did not answer in time.");
    expect(sentenceOf(new Error("boom"))).toBe("boom");
    expect(sentenceOf(42)).toBe("Something went wrong.");
  });
});

describe("retryable", () => {
  it("is true for failures and not-ready states, false for settled ones", () => {
    expect(retryable({ kind: "problem", sentence: "x" })).toBe(true);
    expect(retryable({ kind: "no-library", sentence: "x" })).toBe(true);
    expect(retryable({ kind: "no-app" })).toBe(true);
    expect(retryable({ kind: "too-old", version: "1.0.0" })).toBe(true);
    expect(retryable({ kind: "unlinked" })).toBe(false);
    expect(retryable({ kind: "not-here", id: 3 })).toBe(false);
    expect(retryable({ kind: "book", book, pro: false, transcripts: false })).toBe(false);
  });
});

describe("card wording", () => {
  it("starts the status with a capital and leaves the rest", () => {
    expect(statusText("finished")).toBe("Finished");
    expect(statusText("in progress")).toBe("In progress");
    expect(statusText(" unread ")).toBe("Unread");
    expect(statusText("")).toBe("");
  });
  it("labels the rating", () => {
    expect(ratingText(5)).toBe("Rating: 5 of 5");
  });
});
