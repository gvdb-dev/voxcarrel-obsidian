import { MarkdownView, Notice, type App, type Editor, type TFile } from "obsidian";
import { bookUrl } from "./card-state";
import type { ProDrawer } from "./card";
import type { Book, Highlight, SearchResult } from "./library";
import { quote } from "./note";
import { proSections, searchable, textToInsert, type Answer, type ProPlan } from "./pro-sections";

const TYPING_MS = 300;
const TRIAL_URL = "https://voxcarrel.com/trial/";

/** The open markdown view for this file, or null. */
export function viewFor(app: App, file: TFile | null): MarkdownView | null {
  if (file === null) return null;
  const views = app.workspace
    .getLeavesOfType("markdown")
    .map((l) => l.view)
    .filter((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === file.path);
  const recent = app.workspace.getMostRecentLeaf()?.view;
  const view = views.find((v) => v === recent) ?? views[0];
  return view ?? null;
}

/** Puts the text at the cursor, on lines of its own, kept apart from anything else on the cursor's line. */
export function insertAtCursor(editor: Editor, text: string): void {
  const at = editor.getCursor();
  const line = editor.getLine(at.line);
  const full = textToInsert(text, line.slice(0, at.ch), line.slice(at.ch));
  editor.replaceRange(full, at);
  const lines = full.split("\n");
  const last = lines[lines.length - 1] ?? "";
  editor.setCursor({ line: at.line + lines.length - 1, ch: lines.length === 1 ? at.ch + last.length : last.length });
}

interface Drawn {
  container: HTMLElement;
  stop(): void;
}

/** The drawer for the paid sections, and a way to stop everything it has pending. */
export function createProDrawer(app: App): { draw: ProDrawer; stop(): void } {
  const active = new Set<Drawn>();

  function prune(): void {
    for (const d of active) {
      if (!d.container.isConnected) {
        d.stop();
        active.delete(d);
      }
    }
  }

  const draw: ProDrawer = (container, book, pro, transcripts, library) => {
    prune();
    if (!pro) {
      drawLocked(container);
      return;
    }
    let dead = false;
    let timer: number | null = null;
    let asked = 0;
    const stop = (): void => {
      dead = true;
      asked++;
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    };
    const drawn: Drawn = { container, stop };
    active.add(drawn);
    void proSections({ book, pro, transcripts }, library).then((plan) => {
      if (dead || !container.isConnected || plan.kind !== "pro") return;
      drawPlan(container, book, plan, app, {
        later: (fn) => {
          if (timer !== null) window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            timer = null;
            if (!dead && container.isConnected) fn();
          }, TYPING_MS);
        },
        newer: () => ++asked,
        current: (n) => !dead && n === asked && container.isConnected,
      });
    });
  };

  return {
    draw,
    stop: () => {
      for (const d of active) d.stop();
      active.clear();
    },
  };
}

function drawLocked(container: HTMLElement): void {
  const p = container.createEl("p", { text: "Highlights and search need VoxCarrel Pro. ", cls: "voxcarrel-note" });
  p.createEl("a", { text: "Try it for 30 days", href: TRIAL_URL });
}

interface Timing {
  later(fn: () => void): void;
  newer(): number;
  current(n: number): boolean;
}

function sentence(container: HTMLElement, text: string): void {
  container.createEl("p", { text, cls: "voxcarrel-note voxcarrel-problem" });
}

function openBook(el: HTMLElement, id: number): void {
  el.addEventListener("click", (ev) => {
    ev.preventDefault();
    window.open(bookUrl(id));
  });
}

function drawPlan(container: HTMLElement, book: Book, plan: ProPlan, app: App, timing: Timing): void {
  container.createEl("h4", { text: "Highlights", cls: "voxcarrel-heading" });
  drawHighlights(container, book, plan.highlights, app);

  container.createEl("h4", { text: "Find in this book", cls: "voxcarrel-heading" });
  const input = container.createEl("input", { type: "text", cls: "voxcarrel-search", attr: { placeholder: "Words to find" } });
  if (plan.smallPrint !== null) container.createEl("small", { text: plan.smallPrint, cls: "voxcarrel-small" });
  const results = container.createDiv({ cls: "voxcarrel-results" });
  input.addEventListener("input", () => {
    timing.newer();
    results.empty();
    if (searchable(input.value) === null) return;
    const query = input.value;
    timing.later(() => {
      const mine = timing.newer();
      void plan.search(query).then((answer) => {
        if (!timing.current(mine)) return;
        results.empty();
        drawHits(results, book, answer);
      });
    });
  });

  if (plan.upNext.ok) {
    const next = plan.upNext.value;
    if (next !== null) {
      const line = container.createDiv({ cls: "voxcarrel-upnext" });
      const link = line.createEl("a", { text: `Up next: ${next.title}`, href: bookUrl(next.id) });
      openBook(link, next.id);
    }
  } else {
    sentence(container, plan.upNext.sentence);
  }
}

function drawHighlights(container: HTMLElement, book: Book, answer: Answer<Highlight[]>, app: App): void {
  if (!answer.ok) {
    sentence(container, answer.sentence);
    return;
  }
  if (answer.value.length === 0) {
    container.createEl("p", { text: "No highlights yet.", cls: "voxcarrel-note" });
    return;
  }
  const list = container.createDiv({ cls: "voxcarrel-highlights" });
  for (const h of answer.value) {
    const item = list.createDiv({ cls: "voxcarrel-highlight" });
    item.createDiv({ text: h.text, cls: "voxcarrel-highlight-text" });
    if (h.note !== undefined) item.createDiv({ text: h.note, cls: "voxcarrel-small" });
    const insert = item.createEl("button", { text: "Insert" });
    insert.addEventListener("click", () => {
      const view = viewFor(app, app.workspace.getActiveFile());
      if (view === null) {
        new Notice("Open the note to insert a highlight.");
        return;
      }
      if (view.getMode() === "preview") {
        new Notice("Switch the note to editing to insert a highlight.");
        return;
      }
      insertAtCursor(view.editor, quote(h.text, book.title));
    });
  }
}

function drawHits(results: HTMLElement, book: Book, answer: Answer<SearchResult | null>): void {
  if (!answer.ok) {
    sentence(results, answer.sentence);
    return;
  }
  if (answer.value === null) return;
  const { hits, note } = answer.value;
  if (hits.length === 0) results.createEl("p", { text: "Nothing found in this book.", cls: "voxcarrel-note" });
  const list = results.createDiv({ cls: "voxcarrel-hits" });
  for (const hit of hits) {
    const transcript = hit.source === "transcript";
    const row = transcript ? list.createEl("button", { cls: "voxcarrel-hit" }) : list.createDiv({ cls: "voxcarrel-hit" });
    if (transcript) {
      row.addClass("voxcarrel-hit-transcript");
      openBook(row, book.id);
      if (hit.time !== undefined) row.createSpan({ text: hit.time, cls: "voxcarrel-time" });
    }
    row.createSpan({ text: hit.text });
  }
  if (note !== undefined) results.createEl("small", { text: note, cls: "voxcarrel-small" });
}
