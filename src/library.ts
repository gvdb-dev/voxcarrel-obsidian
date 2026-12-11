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

/** What a search in one book found. `note` is the app's own sentence when it would not search transcripts. */
export interface SearchResult {
  hits: Hit[];
  note?: string;
}

/** The status text the app gives a finished book (LibraryAnswers.status). */
const FINISHED = "finished";
/** The most results the app gives for one question. */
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
    const out: Highlight[] = [];
    for (const h of list(answer.highlights)) {
      const text = str(h.text);
      const note = str(h.note);
      // A highlight that is only a note shows the note as its text.
      const item: Highlight = { text: text ?? note ?? "" };
      if (item.text === "") continue;
      if (text !== undefined && note !== undefined) item.note = note;
      const where = str(h.from);
      if (where !== undefined) item.where = where;
      out.push(item);
    }
    return out;
  }

  /**
   * Highlights (and, when asked, transcript passages) of one book that match the words.
   * The book's own highlights are asked for and matched here: a highlight matches when every
   * word is found, ignoring case, in its text or its note. Transcript passages come from
   * search_transcripts for this book and are filtered on "bookId" as well. When the app refuses the
   * transcript search (bad_request: no transcript, switched off, locked), the highlight hits are still
   * returned, with the app's sentence as `note`. Any other failure means the helper is in trouble and propagates.
   */
  async searchInBook(id: number, words: string, transcripts: boolean): Promise<SearchResult> {
    const wanted = words.toLowerCase().split(/\s+/).filter((w) => w !== "");
    const hits: Hit[] = (await this.highlights(id))
      .filter((h) => {
        const hay = `${h.text} ${h.note ?? ""}`.toLowerCase();
        return wanted.every((w) => hay.includes(w));
      })
      .map((h) => ({ text: h.text, source: "highlight" as const }));
    let note: string | undefined;
    if (transcripts) {
      let said: Obj | null = null;
      try {
        said = obj(await this.tool("search_transcripts", { query: words, id, limit: 25 }));
      } catch (e) {
        if (!(e instanceof HelperError && e.code === "bad_request")) throw e;
        note = e.message;
      }
      for (const p of list(said?.passages)) {
        if (p.bookId !== id || typeof p.passage !== "string") continue;
        const hit: Hit = { text: p.passage, source: "transcript" };
        const time = str(p.time);
        if (time !== undefined) hit.time = time;
        hits.push(hit);
      }
    }
    return note === undefined ? { hits } : { hits, note };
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
