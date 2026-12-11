import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HelperError, Session, once, type HelperSpec } from "../src/helper";

const fake: HelperSpec = { file: process.execPath, args: [join(__dirname, "fake-helper.mjs")] };
const sessions: Session[] = [];
const dirs: string[] = [];

function session(libraryArgs: string[] = []): Session {
  const s = new Session(fake, libraryArgs);
  sessions.push(s);
  return s;
}

afterEach(() => {
  while (sessions.length) sessions.pop()!.stop();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  delete process.env.FAKE_MODE;
  delete process.env.FAKE_PIDFILE;
});

async function rejection(p: Promise<unknown>): Promise<HelperError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(HelperError);
    return e as HelperError;
  }
  throw new Error("expected a rejection");
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function gone(pid: number): Promise<boolean> {
  for (let i = 0; i < 50; i++) {
    if (!alive(pid)) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}

function pidfile(): string {
  const dir = mkdtempSync(join(tmpdir(), "vc-"));
  dirs.push(dir);
  const f = join(dir, "pid");
  process.env.FAKE_PIDFILE = f;
  return f;
}

async function readPid(f: string): Promise<number> {
  for (let i = 0; i < 100; i++) {
    try {
      const n = Number(readFileSync(f, "utf8"));
      if (n > 0) return n;
    } catch {
      // not written yet
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("no pid file");
}

describe("once", () => {
  it("resolves to the parsed object", async () => {
    process.env.FAKE_MODE = "good";
    expect(await once(fake, ["--plugin-status"])).toEqual({ ok: true, args: ["--plugin-status"] });
  });

  it("rejects with the helper's code and sentence", async () => {
    process.env.FAKE_MODE = "error";
    const e = await rejection(once(fake, ["--book", "9"]));
    expect(e.code).toBe("no_such_book");
    expect(e.message).toBe("x");
  });

  it("times out and leaves no child running", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vc-"));
    dirs.push(dir);
    const pidfile = join(dir, "pid");
    process.env.FAKE_MODE = "slow";
    process.env.FAKE_PIDFILE = pidfile;
    const e = await rejection(once(fake, ["--find", "a"], 200));
    expect(e.code).toBe("timeout");
    const pid = Number(readFileSync(pidfile, "utf8"));
    expect(pid).toBeGreaterThan(0);
    expect(alive(pid)).toBe(false);
  });

  it("rejects nonsense", async () => {
    process.env.FAKE_MODE = "nonsense";
    expect((await rejection(once(fake, ["--find", "a"]))).code).toBe("nonsense");
  });

  it("rejects when the helper dies, without hanging", async () => {
    process.env.FAKE_MODE = "dies";
    expect(["died", "nonsense"]).toContain((await rejection(once(fake, ["--find", "a"]))).code);
  });

  it("rejects died when the program does not exist", async () => {
    expect((await rejection(once("/no/such/helper", []))).code).toBe("died");
  });

  it("passes each argument unchanged", async () => {
    process.env.FAKE_MODE = "good";
    const odd = ["--find", '--book 3 "x"'];
    const r = (await once(fake, odd)) as { args: string[] };
    expect(r.args).toEqual(odd);
  });
});

describe("once, silent exit", () => {
  it("rejects died when the program exits with 2 and prints nothing", async () => {
    process.env.FAKE_MODE = "exit2";
    expect((await rejection(once(fake, ["--find", "a"]))).code).toBe("died");
  });
});

describe("Session", () => {
  it("joins one answer line that arrives in two chunks", async () => {
    process.env.FAKE_MODE = "split";
    const s = session();
    const a = (await s.call("t", { n: 1 })) as { tool: string };
    expect(a.tool).toBe("t");
  });

  it("serves two calls from one process", async () => {
    process.env.FAKE_MODE = "good";
    const s = session();
    const a = (await s.call("search", { q: "x" })) as { pid: number; tool: string; arguments: unknown };
    const b = (await s.call("get", { id: 1 })) as { pid: number };
    expect(a.tool).toBe("search");
    expect(a.arguments).toEqual({ q: "x" });
    expect(a.pid).toBe(b.pid);
  });

  it("starts a new process after a death", async () => {
    process.env.FAKE_MODE = "dies";
    const s = session();
    expect(["died", "nonsense"]).toContain((await rejection(s.call("t", {}))).code);
    process.env.FAKE_MODE = "good";
    const a = (await s.call("t", {})) as { pid: number };
    const b = (await s.call("t", {})) as { pid: number };
    expect(a.pid).toBe(b.pid);
  });

  it("recovers after a timeout", async () => {
    process.env.FAKE_MODE = "slow";
    const s = session();
    expect((await rejection(s.call("t", {}, 200))).code).toBe("timeout");
    process.env.FAKE_MODE = "good";
    expect(await s.call("t", {})).toMatchObject({ tool: "t" });
  });

  it("rejects an isError result with its text", async () => {
    process.env.FAKE_MODE = "toolerror";
    const e = await rejection(session().call("t", {}));
    expect(e.code).toBe("bad_request");
    expect(e.message).toBe("book not found");
  });

  it("rejects a JSON-RPC error as bad_request", async () => {
    process.env.FAKE_MODE = "rpcerror";
    const e = await rejection(session().call("t", {}));
    expect(e.code).toBe("bad_request");
    expect(e.message).toBe("no such tool");
  });

  it("returns raw text when it is not JSON", async () => {
    process.env.FAKE_MODE = "plain";
    expect(await session().call("t", {})).toBe("just words");
  });

  it("rejects nonsense output", async () => {
    process.env.FAKE_MODE = "nonsense";
    expect((await rejection(session().call("t", {}))).code).toBe("nonsense");
  });

  it("passes the library arguments to the helper", async () => {
    process.env.FAKE_MODE = "good";
    const s = session(["--library", "/tmp/x y"]);
    expect(await s.call("t", {})).toMatchObject({ tool: "t" });
  });

  it("kills the process when a call times out", async () => {
    const f = pidfile();
    process.env.FAKE_MODE = "slow";
    const s = session();
    expect((await rejection(s.call("t", {}, 200))).code).toBe("timeout");
    expect(await gone(await readPid(f))).toBe(true);
  });

  it("stop() rejects a pending call with died and ends the process", async () => {
    const f = pidfile();
    process.env.FAKE_MODE = "slow";
    const s = session();
    const pending = rejection(s.call("t", {}, 10000));
    const pid = await readPid(f);
    s.stop();
    expect((await pending).code).toBe("died");
    expect(await gone(pid)).toBe(true);
  });

  it("recovers after initialize is refused", async () => {
    const f = pidfile();
    process.env.FAKE_MODE = "initerror";
    const s = session();
    const e = await rejection(s.call("t", {}));
    expect(e.code).toBe("bad_request");
    const bad = await readPid(f);
    expect(await gone(bad)).toBe(true);
    process.env.FAKE_MODE = "good";
    const r = (await s.call("t", {})) as { pid: number };
    expect(r.pid).not.toBe(bad);
  });
});
