import { afterEach, describe, expect, it } from "vitest";
import { join } from "node:path";
import { HelperError, type HelperSpec } from "../src/helper";
import { Library } from "../src/library";

const fake: HelperSpec = { file: process.execPath, args: [join(__dirname, "fake-helper.mjs")] };
const libs: Library[] = [];

function lib(folder = ""): Library {
  process.env.FAKE_LIBRARY = "1";
  const l = new Library(fake, folder);
  libs.push(l);
  return l;
}

afterEach(() => {
  while (libs.length) libs.pop()!.stop();
  delete process.env.FAKE_LIBRARY;
  delete process.env.FAKE_MODE;
});

describe("Library one-shot questions", () => {
  it("status", async () => {
    expect(await lib().status()).toEqual({ api: 1, version: "1.0.2", pro: true, transcripts: false, library: true });
  });

  it("book maps the helper's names", async () => {
    const b = await lib().book(3);
    expect(b).toEqual({
      id: 3,
      title: "Third",
      authors: ["Ann Author"],
      series: "Saga",
      seriesNumber: "3",
      status: "unread",
      rating: 4,
      ownedAs: ["audiobook file", "Audible (audiobook)"],
      cover: "/covers/3.jpg",
      library: "Main",
    });
  });

  it("book fills in absent keys", async () => {
    const b = await lib().book(9);
    expect(b).toMatchObject({ id: 9, authors: [], ownedAs: [], status: "in progress" });
    expect(b!.series).toBeUndefined();
    expect(b!.seriesNumber).toBeUndefined();
    expect(b!.rating).toBeUndefined();
    expect(b!.cover).toBeUndefined();
    expect(b!.library).toBeUndefined();
  });

  it("book is null for no_such_book", async () => {
    expect(await lib().book(99)).toBeNull();
  });

  it("book rethrows other helper errors", async () => {
    process.env.FAKE_MODE = "nonsense";
    await expect(lib().book(3)).rejects.toBeInstanceOf(HelperError);
  });

  it("find returns the books", async () => {
    const found = await lib().find("third");
    expect(found.map((b) => b.id)).toEqual([3]);
  });

  it("passes --library first as two arguments", async () => {
    const l = lib("/my lib");
    const seen = await l.find("echo");
    expect(seen.map((b) => b.title)).toEqual(["--library|/my lib|--find|echo"]);
  });
});

describe("Library Pro questions", () => {
  it("highlights maps text, note and where", async () => {
    expect(await lib().highlights(3)).toEqual([
      { text: "First passage", note: "my note", where: "Kindle" },
      { text: "Second passage", where: "Audible" },
    ]);
  });

  it("searchInBook matches every word in the text or note, ignoring case", async () => {
    const l = lib();
    expect((await l.searchInBook(3, "PASSAGE first", false)).hits).toEqual([{ text: "First passage", source: "highlight" }]);
    expect((await l.searchInBook(3, "My NOTE", false)).hits).toEqual([{ text: "First passage", source: "highlight" }]);
    expect((await l.searchInBook(3, "passage missing", false)).hits).toEqual([]);
  });

  it("searchInBook does not return another book's highlights", async () => {
    const l = lib();
    expect((await l.searchInBook(3, "another", false)).hits).toEqual([]);
    expect((await l.searchInBook(4, "another", false)).hits.map((h) => h.text)).toEqual(["Another passage in four"]);
  });

  it("searchInBook adds transcript hits for this book only", async () => {
    const r = await lib().searchInBook(3, "first", true);
    expect(r.hits).toEqual([
      { text: "First passage", source: "highlight" },
      { text: "Spoken in three", time: "1:02:03", source: "transcript" },
    ]);
    expect(r.note).toBeUndefined();
  });

  it("a transcript refusal keeps the highlight hits and gives the app's sentence", async () => {
    const sentences: Record<string, string> = {
      notranscript: "The library has no transcript for a book with the id 3.",
      nothingtranscribed: "Nothing in this library has been transcribed yet.",
      transcriptsoff: "The owner has not turned on transcripts for assistants.",
      locked: "Transcripts are part of VoxCarrel Pro",
    };
    for (const mode of Object.keys(sentences)) {
      process.env.FAKE_MODE = mode;
      const r = await lib().searchInBook(3, "first", true);
      expect(r.hits.map((h) => h.source)).toEqual(["highlight"]);
      expect(r.note).toContain(sentences[mode]);
    }
  });

  it("a transcript call that kills the helper still rejects", async () => {
    process.env.FAKE_MODE = "transcriptdies";
    const l = lib();
    await expect(l.searchInBook(3, "first", true)).rejects.toBeInstanceOf(HelperError);
  });

  it("a highlight with only a note uses the note as its text, and one with neither is skipped", async () => {
    expect(await lib().highlights(5)).toEqual([
      { text: "only a note", where: "Kindle" },
      { text: "real" },
    ]);
  });

  it("upNext picks the next unfinished book", async () => {
    const l = lib();
    expect((await l.upNext((await l.book(2))!))?.id).toBe(3);
    expect((await l.upNext((await l.book(6))!))?.id).toBe(8);
  });

  it("upNext is null at the end of a series and without a series", async () => {
    const l = lib();
    expect(await l.upNext((await l.book(3))!)).toBeNull();
    expect(await l.upNext((await l.book(9))!)).toBeNull();
  });

  it("stop ends the session and a later call starts a new one", async () => {
    const l = lib();
    await l.highlights(3);
    l.stop();
    expect((await l.highlights(3)).length).toBe(2);
  });

  it("stop before any Pro call is harmless", () => {
    lib().stop();
  });
});
