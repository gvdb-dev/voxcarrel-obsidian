import { MarkdownView, Notice, SuggestModal, type App, type Plugin, type TFile } from "obsidian";
import { NO_APP_SENTENCE, bookUrl, isNote, sentenceOf, tooOldSentence } from "./card-state";
import type { Found } from "./finder";
import type { Book, Library } from "./library";
import { bookIdOf, bookLink } from "./note";

const DELAY_MS = 250;

export interface CommandHost {
  found(): Found | null;
  library(): Library | null;
}

/** The library to ask, or a notice saying why there is none. */
function ready(host: CommandHost): Library | null {
  const found = host.found();
  if (found === null) new Notice("Still looking for VoxCarrel.");
  else if (found.kind === "missing") new Notice(NO_APP_SENTENCE);
  else if (found.kind === "too-old") new Notice(tooOldSentence(found.version));
  else {
    const library = host.library();
    if (library !== null) return library;
    new Notice(NO_APP_SENTENCE);
  }
  return null;
}

class BookSuggest extends SuggestModal<Book> {
  private token = 0;

  constructor(
    app: App,
    private library: Library,
    private onPick: (book: Book) => void,
  ) {
    super(app);
    this.setPlaceholder("Find a book");
    this.emptyStateText = "Type a title or an author.";
  }

  async getSuggestions(query: string): Promise<Book[]> {
    const mine = ++this.token;
    await new Promise<void>((r) => window.setTimeout(r, DELAY_MS));
    if (mine !== this.token || query.trim() === "") return [];
    try {
      const books = await this.library.find(query);
      return mine === this.token ? books : [];
    } catch (e) {
      if (mine === this.token) new Notice(sentenceOf(e));
      return [];
    }
  }

  renderSuggestion(book: Book, el: HTMLElement): void {
    el.createDiv({ text: book.title });
    if (book.authors.length > 0) el.createEl("small", { text: book.authors.join(", ") });
  }

  onChooseSuggestion(book: Book): void {
    this.onPick(book);
  }
}

export function linkNote(plugin: Plugin, host: CommandHost): void {
  const app = plugin.app;
  const file: TFile | null = app.workspace.getActiveFile();
  if (file === null || !isNote(file)) {
    new Notice("Open a note first.");
    return;
  }
  const library = ready(host);
  if (library === null) return;
  new BookSuggest(app, library, (book) => {
    app.fileManager
      .processFrontMatter(file, (fm: Record<string, unknown>) => {
        fm.voxcarrel_book = book.id;
      })
      .catch(() => new Notice("Could not link this note."));
  }).open();
}

export function registerCommands(plugin: Plugin, host: CommandHost, showCard: () => void): void {
  plugin.addCommand({ id: "show-card", name: "Show the book card", callback: showCard });
  plugin.addCommand({ id: "link-note", name: "Link this note to a book", callback: () => linkNote(plugin, host) });
  plugin.addCommand({
    id: "insert-link",
    name: "Insert a link to a book",
    callback: () => {
      const view = isNote(plugin.app.workspace.getActiveFile()) ? plugin.app.workspace.getActiveViewOfType(MarkdownView) : null;
      if (view === null) {
        new Notice("Open a note first.");
        return;
      }
      if (view.getMode() === "preview") {
        new Notice("Switch the note to editing to insert a link.");
        return;
      }
      const editor = view.editor;
      const library = ready(host);
      if (library === null) return;
      new BookSuggest(plugin.app, library, (book) => editor.replaceSelection(bookLink(book))).open();
    },
  });
  plugin.addCommand({
    id: "open-book",
    name: "Open this note's book in the app",
    callback: () => {
      const file = plugin.app.workspace.getActiveFile();
      if (file === null || !isNote(file)) {
        new Notice("Open a note first.");
        return;
      }
      const id = bookIdOf(plugin.app.metadataCache.getFileCache(file)?.frontmatter);
      if (id === null) {
        new Notice("This note is not linked to a book.");
        return;
      }
      window.open(bookUrl(id));
    },
  });
}
