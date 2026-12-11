import { Plugin } from "obsidian";
import { existsSync } from "fs";
import { homedir } from "os";
import { CardView, VIEW_TYPE, type CardHost, type ProDrawer } from "./card";
import { registerCommands, linkNote } from "./commands";
import { execRun, expandHome, findApp, type Found } from "./finder";
import { Library } from "./library";
import { createProDrawer } from "./pro-card";
import { DEFAULT_SETTINGS, VoxCarrelSettingTab, type VoxCarrelSettings } from "./settings";

const SETTLE_MS = 600;

export default class VoxCarrelPlugin extends Plugin implements CardHost {
  settings: VoxCarrelSettings = { ...DEFAULT_SETTINGS };
  drawPro: ProDrawer | null = null;
  private foundApp: Found | null = null;
  private lib: Library | null = null;
  private generation = 0;
  private timer: number | null = null;
  private pro: { stop(): void } | null = null;

  found(): Found | null {
    return this.foundApp;
  }
  library(): Library | null {
    return this.lib;
  }
  linkNote(): void {
    linkNote(this, this);
  }

  async onload(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<VoxCarrelSettings> | null) };
    const pro = createProDrawer(this.app);
    this.pro = pro;
    this.drawPro = pro.draw;
    this.registerView(VIEW_TYPE, (leaf) => new CardView(leaf, this));
    this.addRibbonIcon("book-open", "Show the book card", () => void this.showCard());
    registerCommands(this, this, () => void this.showCard());
    this.addSettingTab(new VoxCarrelSettingTab(this.app, this));
    this.app.workspace.onLayoutReady(() => void this.reconfigure());
  }

  onunload(): void {
    this.generation++;
    this.pro?.stop();
    this.drawPro = null;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.lib?.stop();
    this.lib = null;
  }

  /** Saves the settings, then looks for the app again once typing has stopped. */
  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.reconfigure(), SETTLE_MS);
  }

  private async reconfigure(): Promise<void> {
    const mine = ++this.generation;
    const found = await findApp(this.settings.appPath, homedir(), execRun, existsSync);
    if (mine !== this.generation) return;
    this.lib?.stop();
    this.foundApp = found;
    this.lib = found.kind === "ok" ? new Library(found.helper, expandHome(this.settings.libraryFolder, homedir())) : null;
    this.redrawCards();
  }

  /** Redraws every open card, for example after the app is found again. */
  redrawCards(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof CardView) void leaf.view.redraw();
    }
  }

  private async showCard(): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (leaf === undefined) {
      const right = workspace.getRightLeaf(false);
      if (right === null) return;
      await right.setViewState({ type: VIEW_TYPE, active: true });
      leaf = right;
    }
    await workspace.revealLeaf(leaf);
    this.redrawCards();
  }
}
