import { spawn, type ChildProcess } from "child_process";

export type HelperCode = "no_library" | "no_such_book" | "bad_request" | "timeout" | "died" | "nonsense";

export class HelperError extends Error {
  code: HelperCode;
  constructor(message: string, code: HelperCode) {
    super(message);
    this.name = "HelperError";
    this.code = code;
  }
}

/** The helper program: a path, or a program plus leading arguments (used by tests). */
export type HelperSpec = string | { file: string; args: string[] };

const ONCE_TIMEOUT_MS = 5000;
const CALL_TIMEOUT_MS = 15000;
const PROTOCOL_VERSION = "2025-06-18";
const CLIENT_VERSION = "0.1.1";

function split(helper: HelperSpec, args: string[]): { file: string; args: string[] } {
  return typeof helper === "string"
    ? { file: helper, args }
    : { file: helper.file, args: [...helper.args, ...args] };
}

function start(helper: HelperSpec, args: string[]): ChildProcess {
  const { file, args: all } = split(helper, args);
  return spawn(file, all, { shell: false, stdio: ["pipe", "pipe", "ignore"] });
}

function helperCode(code: unknown): HelperCode {
  return code === "no_library" || code === "no_such_book" || code === "bad_request" ? code : "bad_request";
}

/** Runs the helper once with a command line and returns its one line of JSON. */
export function once(helper: HelperSpec, args: string[], timeoutMs = ONCE_TIMEOUT_MS): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = start(helper, args);
    } catch {
      reject(new HelperError("The VoxCarrel helper could not be started.", "died"));
      return;
    }
    let out = "";
    let timedOut = false;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      fn();
    };
    const timer = window.setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdin?.on("error", () => {});
    child.stdin?.end();
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (d: string) => {
      out += d;
    });
    child.on("error", () =>
      finish(() => reject(new HelperError("The VoxCarrel helper could not be started.", "died"))),
    );
    child.on("close", (code) =>
      finish(() => {
        if (timedOut) {
          reject(new HelperError("The VoxCarrel helper took too long.", "timeout"));
          return;
        }
        const first = out.split("\n").find((l) => l.trim() !== "") ?? "";
        let parsed: unknown;
        try {
          parsed = JSON.parse(first);
        } catch {
          const died = code !== 0;
          reject(
            new HelperError(
              died ? "The VoxCarrel helper stopped unexpectedly." : "The VoxCarrel helper gave an answer that could not be read.",
              died ? "died" : "nonsense",
            ),
          );
          return;
        }
        const obj = parsed as { error?: unknown; code?: unknown } | null;
        if (code !== 0 || (obj && typeof obj === "object" && typeof obj.error === "string")) {
          const msg = obj && typeof obj.error === "string" ? obj.error : "The VoxCarrel helper failed.";
          reject(new HelperError(msg, obj && typeof obj.error === "string" ? helperCode(obj.code) : "died"));
          return;
        }
        resolve(parsed);
      }),
    );
  });
}

type Pending = { resolve: (v: unknown) => void; reject: (e: HelperError) => void };

class Live {
  child: ChildProcess;
  private buf = "";
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private gone = false;
  ready: Promise<void>;
  onGone: () => void = () => {};

  constructor(helper: HelperSpec, args: string[]) {
    this.child = start(helper, args);
    this.child.stdin?.on("error", () => {});
    this.child.stdout?.setEncoding("utf8");
    this.child.stdout?.on("data", (d: string) => this.feed(d));
    this.child.on("error", () => this.fail(new HelperError("The VoxCarrel helper could not be started.", "died")));
    this.child.on("close", () => this.fail(new HelperError("The VoxCarrel helper stopped unexpectedly.", "died")));
    this.ready = this.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "voxcarrel-obsidian", version: CLIENT_VERSION },
    }).then(() => {
      this.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    });
    // A failed start leaves nothing worth keeping: end the process so the next call starts afresh.
    this.ready.catch((e: unknown) =>
      this.fail(e instanceof HelperError ? e : new HelperError("The VoxCarrel helper did not start.", "died")),
    );
  }

  get dead(): boolean {
    return this.gone;
  }

  private send(msg: unknown): void {
    if (this.gone) return;
    this.child.stdin?.write(JSON.stringify(msg) + "\n");
  }

  request(method: string, params: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (this.gone) {
        reject(new HelperError("The VoxCarrel helper stopped unexpectedly.", "died"));
        return;
      }
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  private feed(chunk: string): void {
    this.buf += chunk;
    let at: number;
    while ((at = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, at).trim();
      this.buf = this.buf.slice(at + 1);
      if (line !== "") this.handle(line);
    }
  }

  private handle(line: string): void {
    let msg: { id?: unknown; result?: unknown; error?: { message?: unknown } };
    try {
      msg = JSON.parse(line) as typeof msg;
    } catch {
      this.fail(new HelperError("The VoxCarrel helper gave an answer that could not be read.", "nonsense"));
      return;
    }
    if (typeof msg !== "object" || msg === null || typeof msg.id !== "number") return; // notification
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (msg.error) {
      const text = typeof msg.error.message === "string" ? msg.error.message : "The VoxCarrel helper refused the request.";
      p.reject(new HelperError(text, "bad_request"));
    } else {
      p.resolve(msg.result);
    }
  }

  /** Ends the process and fails everything still waiting. */
  fail(err: HelperError): void {
    const first = !this.gone;
    this.gone = true;
    if (first) {
      this.child.kill("SIGKILL");
      this.onGone();
    }
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) p.reject(err);
  }
}

/** One long-running helper process; started on the first call and again after any failure. */
export class Session {
  private live: Live | null = null;

  constructor(
    private helper: HelperSpec,
    private libraryArgs: string[],
  ) {}

  async call(tool: string, args: Record<string, unknown>, timeoutMs = CALL_TIMEOUT_MS): Promise<unknown> {
    let live = this.live;
    if (!live || live.dead) {
      try {
        live = new Live(this.helper, this.libraryArgs);
      } catch {
        throw new HelperError("The VoxCarrel helper could not be started.", "died");
      }
      const made = live;
      made.onGone = () => {
        if (this.live === made) this.live = null;
      };
      this.live = made;
    }
    const current = live;
    let timer: number | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        const err = new HelperError("The VoxCarrel helper took too long.", "timeout");
        current.fail(err);
        reject(err);
      }, timeoutMs);
    });
    try {
      const work = (async () => {
        await current.ready;
        return current.request("tools/call", { name: tool, arguments: args });
      })();
      work.catch(() => {});
      return unwrap(await Promise.race([work, timeout]));
    } finally {
      window.clearTimeout(timer);
    }
  }

  stop(): void {
    const live = this.live;
    this.live = null;
    live?.fail(new HelperError("The VoxCarrel helper was stopped.", "died"));
  }
}

function unwrap(result: unknown): unknown {
  const r = result as { content?: unknown; isError?: unknown } | null;
  const content: unknown = r?.content;
  const first = Array.isArray(content) ? (content[0] as { type?: unknown; text?: unknown } | undefined) : undefined;
  if (!r || typeof first?.text !== "string") {
    throw new HelperError("The VoxCarrel helper gave an answer that could not be read.", "nonsense");
  }
  if (r.isError === true) throw new HelperError(first.text, "bad_request");
  try {
    return JSON.parse(first.text);
  } catch {
    return first.text;
  }
}
