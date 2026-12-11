import { HelperError, Session, once, type HelperSpec } from "./helper";

export interface Book {
  id: number;
  title: string;
  authors: string[];
  series?: string;
  seriesNumber?: string;
  status: string;
  rating?: number;
  ownedAs: string[];
  cover?: string;
  library?: string;
}
export interface Status {
  api: number;
  version: string;
  pro: boolean;
  transcripts: boolean;
  library: boolean;
}
export interface Highlight {
  text: string;
  note?: string;
  where?: string;
}
export interface Hit {
  text: string;
  time?: string;
  source: "highlight" | "transcript";
}

/** The status text the app gives a finished book (LibraryAnswers.status). */
const FINISHED = "finished";
/** The most results the app ever gives; asked for so that filtering by book leaves nothing out. */
const MOST_RESULTS = 200;

type Obj = Record<string, unknown>;

function obj(v: unknown): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new HelperError("The VoxCarrel helper gave an answer that could not be read.", "nonsense");
  }
  return v as Obj;
}

function list(v: unknown): Obj[] {
  return Array.isArray(v) ? v.filter((x): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x)) : [];
}

function texts(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

function toBook(raw: Obj): Book {
  if (typeof raw.id !== "number" || typeof raw.title !== "string") {
    throw new HelperError("The VoxCarrel helper gave an answer that could not be read.", "nonsense");
  }
  const book: Book = {
    id: raw.id,
    title: raw.title,
    authors: texts(raw.authors),
    status: str(raw.status) ?? "",
    ownedAs: texts(raw.owned_as),
  };
  const series = str(raw.series);
  if (series !== undefined) book.series = series;
  const seriesNumber = str(raw.series_number);
  if (seriesNumber !== undefined) book.seriesNumber = seriesNumber;
  if (typeof raw.rating === "number" && raw.rating > 0) book.rating = raw.rating;
  const library = str(raw.library);
  if (library !== undefined) book.library = library;
  const cover = str(raw.cover);
  if (cover !== undefined) book.cover = cover;
  return book;
}

/** Typed questions to the helper. The long-running session starts on the first Pro call. */
export class Library {
  private session: Session | null = null;
  private libraryArgs: string[];

  constructor(
    private helper: HelperSpec,
    libraryFolder: string,
  ) {
    this.libraryArgs = libraryFolder !== "" ? ["--library", libraryFolder] : [];
  }

  private one(args: string[]): Promise<unknown> {
    return once(this.helper, [...this.libraryArgs, ...args]);
  }

  private tool(name: string, args: Record<string, unknown>): Promise<unknown> {
    this.session ??= new Session(this.helper, this.libraryArgs);
    return this.session.call(name, args);
  }

  async status(): Promise<Status> {
    const s = obj(await this.one(["--plugin-status"]));
    return {
      api: typeof s.api === "number" ? s.api : 0,
      version: typeof s.version === "string" ? s.version : "",
      pro: s.pro === true,
      transcripts: s.transcripts === true,
      library: s.library === true,
    };
  }

  async book(id: number): Promise<Book | null> {
    try {
      return toBook(obj(await this.one(["--book", String(id)])));
    } catch (e) {
      if (e instanceof HelperError && e.code === "no_such_book") return null;
      throw e;
    }
  }

  async find(words: string): Promise<Book[]> {
    const found = obj(await this.one(["--find", words]));
    return list(found.books).map((b) => toBook(b));
  }

  async highlights(id: number): Promise<Highlight[]> {
    const answer = obj(await this.tool("book_highlights", { id, limit: MOST_RESULTS }));
    return list(answer.highlights).map((h) => {
      const out: Highlight = { text: typeof h.text === "string" ? h.text : "" };
      const note = str(h.note);
      if (note !== undefined) out.note = note;
      const where = str(h.from);
      if (where !== undefined) out.where = where;
      return out;
    });
  }

  /**
   * Highlights (and, when asked, transcript passages) of one book that match the words.
   * search_highlights has no book argument and names the book as "book_id", so it is
   * asked for the most results and filtered here. search_transcripts takes "id" and is
   * filtered on "bookId" as well.
   */
  async searchInBook(id: number, words: string, transcripts: boolean): Promise<Hit[]> {
    const hits: Hit[] = [];
    const found = obj(await this.tool("search_highlights", { query: words, limit: MOST_RESULTS }));
    for (const h of list(found.highlights)) {
      if (h.book_id !== id || typeof h.text !== "string") continue;
      hits.push({ text: h.text, source: "highlight" });
    }
    if (transcripts) {
      let said: Obj | null = null;
      try {
        said = obj(await this.tool("search_transcripts", { query: words, id, limit: 25 }));
      } catch (e) {
        // A book that has no transcript is an answer, not a failure: keep the highlights.
        if (!(e instanceof HelperError && e.code === "bad_request")) throw e;
      }
      for (const p of list(said?.passages)) {
        if (p.bookId !== id || typeof p.passage !== "string") continue;
        const hit: Hit = { text: p.passage, source: "transcript" };
        const time = str(p.time);
        if (time !== undefined) hit.time = time;
        hits.push(hit);
      }
    }
    return hits;
  }

  /** The first book after this one in its series that is not finished, or null. */
  async upNext(book: Book): Promise<Book | null> {
    if (book.series === undefined || book.seriesNumber === undefined) return null;
    const here = Number(book.seriesNumber);
    if (!Number.isFinite(here)) return null;
    const answer = obj(await this.tool("series", { name: book.series }));
    const later = list(answer.books)
      .map((b) => toBook(b))
      .filter((b) => b.id !== book.id && b.status !== FINISHED && b.seriesNumber !== undefined && Number(b.seriesNumber) > here)
      .sort((a, b) => Number(a.seriesNumber) - Number(b.seriesNumber));
    return later[0] ?? null;
  }

  stop(): void {
    this.session?.stop();
    this.session = null;
  }
}
