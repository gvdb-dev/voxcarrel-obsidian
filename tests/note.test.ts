import { describe, expect, it } from "vitest";
import { bookIdOf, bookLink, quote } from "../src/note";

describe("bookIdOf", () => {
  it("reads a whole number above zero", () => {
    expect(bookIdOf({ voxcarrel_book: 12 })).toBe(12);
  });
  it("takes 12.0, which is 12", () => {
    expect(bookIdOf({ voxcarrel_book: 12.0 })).toBe(12);
  });
  it("takes digits typed as text", () => {
    expect(bookIdOf({ voxcarrel_book: "12" })).toBe(12);
    expect(bookIdOf({ voxcarrel_book: " 12 " })).toBe(12);
    expect(bookIdOf({ voxcarrel_book: "007" })).toBe(7);
  });
  it("gives null for anything else", () => {
    for (const v of ["", "0", "-3", "1.5", "12a", "1e3", "0x10", "9999999999999999", "abc", [12], 1.5, 0, -3, null, undefined, NaN, Infinity, true, Number.MAX_SAFE_INTEGER + 1]) {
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

describe("bookLink with awkward titles", () => {
  const target = (id: number) => `](voxcarrel://book/${id})`;
  it("collapses line breaks to a space", () => {
    expect(bookLink({ id: 1, title: "A\n\nB\r\nC" })).toBe("[A B C](voxcarrel://book/1)");
  });
  it("escapes backticks", () => {
    expect(bookLink({ id: 1, title: "a`b" })).toBe("[a\\`b](voxcarrel://book/1)");
  });
  it("keeps a parenthesis and a fake link target inside one link", () => {
    expect(bookLink({ id: 5, title: "x)y" })).toBe("[x)y](voxcarrel://book/5)");
    const t = "x](javascript:alert(1))";
    const out = bookLink({ id: 5, title: t });
    expect(out).toBe("[x\\](javascript:alert(1))](voxcarrel://book/5)");
    expect(out.endsWith(target(5))).toBe(true);
  });
});

describe("quote", () => {
  it("keeps a title with line breaks on the last quoted line", () => {
    expect(quote("t", "A\n# heading\r\nB")).toBe("> t\n> (A # heading B)");
  });
  it("keeps every line in the blockquote and ends with the title", () => {
    expect(quote("one\ntwo\n\n# three", "Dune")).toBe("> one\n> two\n> \n> # three\n> (Dune)");
  });
  it("treats CRLF and CR as line breaks", () => {
    expect(quote("a\r\nb\rc", "T")).toBe("> a\n> b\n> c\n> (T)");
  });
});
