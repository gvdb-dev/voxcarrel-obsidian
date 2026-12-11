import { describe, expect, it } from "vitest";
import { atLeast, execRun, expandHome, findApp, BUNDLE_ID, type Run } from "../src/finder";

const HOME = "/Users/someone";
const SYS = "/Applications/VoxCarrel.app";
const USER = `${HOME}/Applications/VoxCarrel.app`;

type Calls = { file: string; args: string[] }[];

function fakeRun(bundles: Record<string, string>, version: string, calls: Calls = []): Run {
  return async (file, args) => {
    calls.push({ file, args });
    if (file === "/usr/bin/plutil") {
      const plist = args[args.length - 1];
      const app = plist.replace("/Contents/Info.plist", "");
      return app in bundles ? { code: 0, out: bundles[app] + "\n" } : { code: 1, out: "" };
    }
    if (args[0] === "--version") return { code: 0, out: version + "\n" };
    return { code: 1, out: "" };
  };
}

describe("atLeast", () => {
  it("compares dotted versions numerically", () => {
    expect(atLeast("1.0.2", "1.0.2")).toBe(true);
    expect(atLeast("1.1", "1.0.2")).toBe(true);
    expect(atLeast("1.0.10", "1.0.2")).toBe(true);
    expect(atLeast("1.0.1", "1.0.2")).toBe(false);
    expect(atLeast("dev", "1.0.2")).toBe(true);
    expect(atLeast("", "1.0.2")).toBe(false);
  });
});

describe("findApp", () => {
  it("reports missing when nothing exists", async () => {
    const r = await findApp("", HOME, fakeRun({}, "1.0.2"), () => false);
    expect(r).toEqual({ kind: "missing" });
  });

  it("passes over an app with another bundle id and tries the next", async () => {
    const run = fakeRun({ [SYS]: "com.other.App", [USER]: BUNDLE_ID }, "1.2.0");
    const r = await findApp("", HOME, run, () => true);
    expect(r).toEqual({
      kind: "ok",
      app: USER,
      helper: expect.stringContaining(USER),
      version: "1.2.0",
    });
  });

  it("reports too-old with the version", async () => {
    const run = fakeRun({ [SYS]: BUNDLE_ID }, "1.0.1");
    const r = await findApp("", HOME, run, (p) => p === SYS);
    expect(r).toEqual({ kind: "too-old", version: "1.0.1" });
  });

  it("prefers the setting path and passes it as one unchanged argument", async () => {
    const odd = "/Volumes/Mijn Schijf/Bücher 本/VoxCarrel.app";
    const calls: Calls = [];
    const run = fakeRun({ [odd]: BUNDLE_ID, [SYS]: BUNDLE_ID }, "1.0.2", calls);
    const r = await findApp(odd, HOME, run, () => true);
    expect(r.kind).toBe("ok");
    if (r.kind === "ok") expect(r.app).toBe(odd);
    expect(calls[0].file).toBe("/usr/bin/plutil");
    expect(calls[0].args).toContain(`${odd}/Contents/Info.plist`);
  });
});

describe("findApp edge cases", () => {
  it("skips an app whose plist cannot be read", async () => {
    const r = await findApp("", HOME, fakeRun({}, "1.0.2"), () => true);
    expect(r).toEqual({ kind: "missing" });
  });

  it("skips an app whose helper fails on --version", async () => {
    const run: Run = async (file) => (file === "/usr/bin/plutil" ? { code: 0, out: BUNDLE_ID + "\n" } : { code: 1, out: "" });
    expect(await findApp("", HOME, run, () => true)).toEqual({ kind: "missing" });
  });

  it("accepts a build from source (dev)", async () => {
    const r = await findApp("", HOME, fakeRun({ [SYS]: BUNDLE_ID }, "dev"), (p) => p === SYS);
    expect(r).toMatchObject({ kind: "ok", app: SYS, version: "dev" });
  });

  it("takes a good second app over a too-old first", async () => {
    const run: Run = async (file, args) => {
      if (file === "/usr/bin/plutil") return { code: 0, out: BUNDLE_ID + "\n" };
      return { code: 0, out: (file.startsWith(SYS) ? "1.0.0" : "1.3.0") + "\n" };
    };
    const r = await findApp("", HOME, run, () => true);
    expect(r).toMatchObject({ kind: "ok", app: USER, version: "1.3.0" });
  });

  it("expands a leading ~/ in the setting path", async () => {
    const calls: Calls = [];
    const r = await findApp("~/Apps/VoxCarrel.app", HOME, fakeRun({ [`${HOME}/Apps/VoxCarrel.app`]: BUNDLE_ID }, "1.0.2", calls), () => true);
    expect(r).toMatchObject({ kind: "ok", app: `${HOME}/Apps/VoxCarrel.app` });
  });
});

describe("expandHome", () => {
  it("expands a leading ~/ and a bare ~, and nothing else", () => {
    expect(expandHome("~/Applications/VoxCarrel.app", HOME)).toBe(`${HOME}/Applications/VoxCarrel.app`);
    expect(expandHome("~", HOME)).toBe(HOME);
    expect(expandHome("/a/~/b", HOME)).toBe("/a/~/b");
    expect(expandHome("~other/x", HOME)).toBe("~other/x");
    expect(expandHome("", HOME)).toBe("");
  });
});

describe("execRun", () => {
  it("passes an odd path as one unchanged argument", async () => {
    const oddPath = "/Volumes/Mijn Schijf/it's \"q\" Bücher 本/x";
    const r = await execRun("/bin/echo", [oddPath], 2000);
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe(oddPath);
  });

  it("resolves with a non-zero code when the program does not exist", async () => {
    const r = await execRun("/no/such/binary", [], 2000);
    expect(r.code).not.toBe(0);
  });
});
