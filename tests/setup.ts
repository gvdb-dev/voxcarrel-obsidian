// The plugin runs in Obsidian, where timers are asked of the window. Under test there is none, so the global stands in.
(globalThis as Record<string, unknown>).window ??= globalThis;
