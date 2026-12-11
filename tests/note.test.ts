import { describe, expect, it } from "vitest";
import { bookIdOf, bookLink, quote } from "../src/note";

describe("bookIdOf", () => {
  it("reads a whole number above zero", () => {
    expect(bookIdOf({ voxcarrel_book: 12 })).toBe(12);
  });
  it("gives null for anything else", () => {
    for (const v of ["12", "abc", [12], 1.5, 0, -3, null, undefined, NaN, Infinity]) {
      expect(bookIdOf({ voxcarrel_book: v })).toBeNull();
    }
    expect(bookIdOf({})).toBeNull();
    expect(bookIdOf(null)).toBeNull();
    expect(bookIdOf("text")).toBeNull();
    expect(bookIdOf(12)).toBeNull();
    expect(bookIdOf([12])).toBeNull();
  });
});

describe("bookLink", () => {
  it("escapes brackets and backslashes in the title", () => {
    expect(bookLink({ id: 3, title: "A [B] \\ C" })).toBe("[A \\[B\\] \\\\ C](voxcarrel://book/3)");
  });
  it("leaves a plain title alone", () => {
    expect(bookLink({ id: 12, title: "Dune" })).toBe("[Dune](voxcarrel://book/12)");
  });
});

describe("quote", () => {
  it("keeps every line in the blockquote and ends with the title", () => {
    expect(quote("one\ntwo\n\n# three", "Dune")).toBe("> one\n> two\n> \n> # three\n> (Dune)");
  });
  it("treats CRLF and CR as line breaks", () => {
    expect(quote("a\r\nb\rc", "T")).toBe("> a\n> b\n> c\n> (T)");
  });
});
