import { PluginSettingTab, Setting, type App } from "obsidian";
import type VoxCarrelPlugin from "./main";

export interface VoxCarrelSettings {
  appPath: string;
  libraryFolder: string;
}

export const DEFAULT_SETTINGS: VoxCarrelSettings = { appPath: "", libraryFolder: "" };

export class VoxCarrelSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: VoxCarrelPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("VoxCarrel app")
      .setDesc("The path to VoxCarrel. Leave empty to look in the usual places.")
      .addText((t) =>
        t
          .setPlaceholder("/Applications/VoxCarrel.app")
          .setValue(this.plugin.settings.appPath)
          .onChange(async (v) => {
            this.plugin.settings.appPath = v.trim();
            await this.plugin.saveSettings();
          }),
      );
    new Setting(containerEl)
      .setName("Library folder")
      .setDesc("Leave empty to use the library VoxCarrel last had open.")
      .addText((t) =>
        t.setValue(this.plugin.settings.libraryFolder).onChange(async (v) => {
          this.plugin.settings.libraryFolder = v.trim();
          await this.plugin.saveSettings();
        }),
      );
  }
}
