import { describe, expect, it, vi } from "vitest";
import { HelperError } from "../src/helper";
import type { Book, Library } from "../src/library";
import { quote } from "../src/note";
import { MIN_QUERY, proSections, searchable, textToInsert } from "../src/pro-sections";

const book: Book = { id: 12, title: "Title", authors: [], series: "S", seriesNumber: "1", status: "reading", ownedAs: [] };
const next: Book = { id: 13, title: "Next", authors: [], status: "", ownedAs: [] };

function fake(over: Partial<Record<"highlights" | "searchInBook" | "upNext", unknown>> = {}) {
  const highlights = vi.fn((over.highlights as () => Promise<unknown>) ?? (async () => [{ text: "a" }]));
  const searchInBook = vi.fn((over.searchInBook as () => Promise<unknown>) ?? (async () => ({ hits: [] })));
  const upNext = vi.fn((over.upNext as () => Promise<unknown>) ?? (async () => next));
  return { lib: { highlights, searchInBook, upNext } as unknown as Library, highlights, searchInBook, upNext };
}
const st = (pro: boolean, transcripts = true) => ({ book, pro, transcripts });

describe("proSections", () => {
  it("makes no call without Pro", async () => {
    const f = fake();
    const plan = await proSections(st(false), f.lib);
    expect(plan).toEqual({ kind: "locked" });
    expect(f.highlights).not.toHaveBeenCalled();
    expect(f.upNext).not.toHaveBeenCalled();
    expect(f.searchInBook).not.toHaveBeenCalled();
  });

  it("asks highlights and up next once each with Pro", async () => {
    const f = fake();
    const plan = await proSections(st(true), f.lib);
    expect(f.highlights).toHaveBeenCalledTimes(1);
    expect(f.highlights).toHaveBeenCalledWith(12);
    expect(f.upNext).toHaveBeenCalledTimes(1);
    if (plan.kind !== "pro") throw new Error("expected pro");
    expect(plan.highlights).toEqual({ ok: true, value: [{ text: "a" }] });
    expect(plan.upNext).toEqual({ ok: true, value: next });
    expect(f.searchInBook).not.toHaveBeenCalled();
  });

  it("one failed section does not blank the other", async () => {
    const f = fake({ highlights: async () => { throw new HelperError("x", "timeout"); } });
    const plan = await proSections(st(true), f.lib);
    if (plan.kind !== "pro") throw new Error("expected pro");
    expect(plan.highlights).toEqual({ ok: false, sentence: "VoxCarrel did not answer in time." });
    expect(plan.upNext.ok).toBe(true);
  });

  it("searches with the transcripts flag as given, and says so when off", async () => {
    const f = fake();
    const off = await proSections(st(true, false), f.lib);
    if (off.kind !== "pro") throw new Error("expected pro");
    expect(off.smallPrint).toBe("Transcripts are not shared with other programs (VoxCarrel, Settings).");
    await off.search("dune");
    expect(f.searchInBook).toHaveBeenLastCalledWith(12, "dune", false);
    const on = await proSections(st(true, true), f.lib);
    if (on.kind !== "pro") throw new Error("expected pro");
    expect(on.smallPrint).toBeNull();
    await on.search("  dune ");
    expect(f.searchInBook).toHaveBeenLastCalledWith(12, "dune", true);
  });

  it("a search of 1 letter asks nothing", async () => {
    const f = fake();
    const plan = await proSections(st(true), f.lib);
    if (plan.kind !== "pro") throw new Error("expected pro");
    expect(await plan.search(" a ")).toEqual({ ok: true, value: null });
    expect(f.searchInBook).not.toHaveBeenCalled();
  });

  it("a failed search gives a sentence", async () => {
    const f = fake({ searchInBook: async () => { throw new Error("boom"); } });
    const plan = await proSections(st(true), f.lib);
    if (plan.kind !== "pro") throw new Error("expected pro");
    expect(await plan.search("dune")).toEqual({ ok: false, sentence: "boom" });
  });
});

describe("searchable", () => {
  it("needs at least 2 letters after trimming", () => {
    expect(MIN_QUERY).toBe(2);
    expect(searchable("")).toBeNull();
    expect(searchable(" a ")).toBeNull();
    expect(searchable(" ab ")).toBe("ab");
  });
});

describe("quote as inserted", () => {
  it("quotes every line and ends with the title", () => {
    expect(quote("x\n# y", "Title")).toBe("> x\n> # y\n> (Title)");
  });
});

describe("textToInsert", () => {
  const q = "> x\n> (T)";
  it("on an empty line: no blank line before, one newline after", () => {
    expect(textToInsert(q, "", "")).toBe(q + "\n");
  });
  it("at the start of a non-empty line: no leading newline, blank line after", () => {
    expect(textToInsert(q, "", "rest")).toBe(q + "\n\n");
  });
  it("in the middle of a line: blank line before and after", () => {
    expect(textToInsert(q, "ab", "cd")).toBe("\n\n" + q + "\n\n");
  });
  it("at the end of a non-empty line: blank line before, one newline after", () => {
    expect(textToInsert(q, "ab", "")).toBe("\n\n" + q + "\n");
  });
});
