import { execFile } from "child_process";

export const MIN_VERSION = "1.0.2";
export const BUNDLE_ID = "app.voxcarrel.VoxCarrel";

export type Found =
  | { kind: "ok"; app: string; helper: string; version: string }
  | { kind: "missing" }
  | { kind: "too-old"; version: string };

export type Run = (
  file: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ code: number; out: string }>;

const PLUTIL = "/usr/bin/plutil";
const STEP_TIMEOUT_MS = 5000;

/** True when `version` is the same as or newer than `floor`. "dev" (a build from source) always passes. */
export function atLeast(version: string, floor: string): boolean {
  const v = version.trim();
  if (v === "dev") return true;
  const have = parse(v);
  const need = parse(floor);
  if (!have || !need) return false;
  const n = Math.max(have.length, need.length);
  for (let i = 0; i < n; i++) {
    const a = have[i] ?? 0;
    const b = need[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

function parse(v: string): number[] | null {
  if (!/^\d+(\.\d+)*$/.test(v)) return null;
  return v.split(".").map(Number);
}

/** A leading `~/` (or a bare `~`) becomes the home folder. Anything else is returned as given. */
export function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? home + path.slice(1) : path;
}

/** Looks for VoxCarrel in the setting path, then the system and user Applications folders. */
export async function findApp(
  settingPath: string,
  home: string,
  run: Run,
  exists: (p: string) => boolean,
): Promise<Found> {
  const candidates: string[] = [];
  if (settingPath !== "") candidates.push(expandHome(settingPath, home));
  candidates.push("/Applications/VoxCarrel.app", `${home}/Applications/VoxCarrel.app`);

  let tooOld: Found | null = null;
  for (const app of candidates) {
    if (!exists(app)) continue;
    try {
      const id = await run(
        PLUTIL,
        ["-extract", "CFBundleIdentifier", "raw", `${app}/Contents/Info.plist`],
        STEP_TIMEOUT_MS,
      );
      if (id.code !== 0 || id.out.trim() !== BUNDLE_ID) continue;

      const helper = `${app}/Contents/MacOS/voxcarrel-mcp`;
      const ver = await run(helper, ["--version"], STEP_TIMEOUT_MS);
      if (ver.code !== 0) continue;
      const version = ver.out.trim();
      if (!atLeast(version, MIN_VERSION)) {
        tooOld ??= { kind: "too-old", version };
        continue;
      }
      return { kind: "ok", app, helper, version };
    } catch {
      continue;
    }
  }
  return tooOld ?? { kind: "missing" };
}

/** Real `Run`: starts the program directly with an argument array, never through a shell. */
export const execRun: Run = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, encoding: "utf8" }, (err, stdout) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ code, out: stdout ?? "" });
    });
  });
