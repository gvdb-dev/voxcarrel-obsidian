import { ItemView, type CachedMetadata, type TFile, type WorkspaceLeaf } from "obsidian";
import { promises as fs } from "fs";
import { bookUrl, cardKey, cardState, isNote, ratingText, retryable, statusText, tooOldSentence, NO_APP_SENTENCE, type CardState } from "./card-state";
import type { Found } from "./finder";
import type { Book, Library } from "./library";

export const VIEW_TYPE = "voxcarrel-card";

/** Draws the paid sections into the container. */
export type ProDrawer = (container: HTMLElement, book: Book, pro: boolean, transcripts: boolean, library: Library) => void;

/** What the card needs from the plugin. */
export interface CardHost {
  /** Null while the app is still being looked for. */
  found(): Found | null;
  library(): Library | null;
  /** Draws the paid sections. Called with the empty `voxcarrel-pro` container after the free part is drawn. */
  drawPro: ProDrawer | null;
  linkNote(): void;
}

const COVER_TYPES: Record<string, string> = { png: "image/png", gif: "image/gif", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg" };

function coverType(path: string): string {
  return COVER_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "image/jpeg";
}

export class CardView extends ItemView {
  private token = 0;
  private coverUrl: string | null = null;
  /** What the card shows now (see cardKey), or null when it shows no note. */
  private shown: string | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private host: CardHost,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }
  getDisplayText(): string {
    return "VoxCarrel";
  }
  getIcon(): string {
    return "book-open";
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("voxcarrel-card");
    this.registerEvent(this.app.workspace.on("file-open", () => void this.redraw()));
    this.registerEvent(
      this.app.metadataCache.on("changed", (file: TFile, _data: string, cache: CachedMetadata) => {
        if (file.path !== this.app.workspace.getActiveFile()?.path) return;
        // Typing changes the cache on every save; only a different note or book needs a new card.
        if (cardKey(file.path, cache.frontmatter) !== this.shown) void this.redraw();
      }),
    );
    await this.redraw();
  }

  async onClose(): Promise<void> {
    this.token++;
    this.revokeCover();
  }

  private revokeCover(): void {
    if (this.coverUrl !== null) URL.revokeObjectURL(this.coverUrl);
    this.coverUrl = null;
  }

  async redraw(): Promise<void> {
    const mine = ++this.token;
    const el = this.contentEl;
    const found = this.host.found();
    if (found === null) {
      this.shown = null;
      this.revokeCover();
      el.empty();
      el.createEl("p", { text: "Looking for VoxCarrel.", cls: "voxcarrel-note" });
      return;
    }
    const file = this.app.workspace.getActiveFile();
    if (!isNote(file) || file === null) {
      this.shown = null;
      this.revokeCover();
      el.empty();
      el.createEl("p", { text: "Open a note to see its book.", cls: "voxcarrel-note" });
      return;
    }
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const library = this.host.library();
    this.shown = cardKey(file.path, frontmatter);
    const state = await cardState(found, library, frontmatter);
    if (mine !== this.token) return;
    if (retryable(state)) this.shown = null;
    this.revokeCover();
    el.empty();
    this.draw(state, library);
  }

  private draw(state: CardState, library: Library | null): void {
    const el = this.contentEl;
    switch (state.kind) {
      case "no-app": {
        const p = el.createEl("p", { text: `${NO_APP_SENTENCE} `, cls: "voxcarrel-note" });
        p.createEl("a", { text: "Get VoxCarrel", href: "https://voxcarrel.com" });
        return;
      }
      case "too-old":
        el.createEl("p", { text: tooOldSentence(state.version), cls: "voxcarrel-note" });
        return;
      case "no-library":
      case "problem":
        el.createEl("p", { text: state.sentence, cls: "voxcarrel-note" });
        return;
      case "unlinked": {
        el.createEl("p", { text: "This note is not linked to a book.", cls: "voxcarrel-note" });
        const b = el.createEl("button", { text: "Link to a book" });
        b.addEventListener("click", () => this.host.linkNote());
        return;
      }
      case "not-here":
        el.createEl("p", { text: "That book is not in this library.", cls: "voxcarrel-note" });
        return;
      case "book":
        this.drawBook(state.book, state.pro, state.transcripts, library);
    }
  }

  private drawBook(book: Book, pro: boolean, transcripts: boolean, library: Library | null): void {
    const el = this.contentEl;
    const mine = this.token;
    const coverSlot = el.createDiv({ cls: "voxcarrel-cover" });
    el.createEl("h3", { text: book.title, cls: "voxcarrel-title" });
    if (book.authors.length > 0) el.createDiv({ text: book.authors.join(", "), cls: "voxcarrel-authors" });
    if (book.series !== undefined) {
      const n = book.seriesNumber !== undefined ? `, book ${book.seriesNumber}` : "";
      el.createDiv({ text: `${book.series}${n}`, cls: "voxcarrel-series" });
    }
    if (statusText(book.status) !== "") el.createDiv({ text: statusText(book.status), cls: "voxcarrel-status" });
    if (book.rating !== undefined) el.createDiv({ text: ratingText(book.rating), cls: "voxcarrel-rating" });
    if (book.ownedAs.length > 0) el.createDiv({ text: `Owned as: ${book.ownedAs.join(", ")}`, cls: "voxcarrel-owned" });
    const open = el.createEl("button", { text: "Open in VoxCarrel", cls: "voxcarrel-open" });
    open.addEventListener("click", () => window.open(bookUrl(book.id)));
    const proEl = el.createDiv({ cls: "voxcarrel-pro" });
    if (library !== null && this.host.drawPro !== null) this.host.drawPro(proEl, book, pro, transcripts, library);

    if (book.cover !== undefined) void this.loadCover(book.cover, coverSlot, mine);
  }

  private async loadCover(path: string, slot: HTMLElement, mine: number): Promise<void> {
    let data: Buffer;
    try {
      data = await fs.readFile(path);
    } catch {
      return;
    }
    if (mine !== this.token) return;
    const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: coverType(path) }));
    this.coverUrl = url;
    slot.createEl("img", { attr: { src: url, alt: "" } });
  }
}
