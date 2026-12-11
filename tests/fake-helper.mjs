// Stand-in for voxcarrel-mcp in tests. Behaviour is chosen with FAKE_MODE:
// good, slow (never answers), dies (exits after half a line), nonsense (prints "not json"),
// error (prints a helper error and exits 1), toolerror, rpcerror and initerror (session only).
// FAKE_PIDFILE, when set, receives this process id.
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const mode = process.env.FAKE_MODE ?? "good";
const argv = process.argv.slice(2);
if (process.env.FAKE_PIDFILE) writeFileSync(process.env.FAKE_PIDFILE, String(process.pid));

const oneShot = argv.some((a) => ["--plugin-status", "--book", "--find"].includes(a));

function line(text, then) {
  process.stdout.write(text + "\n", then);
}

function dieHalfway() {
  process.stdout.write('{"jsonrpc":"2.0","id":', () => process.exit(1));
}

if (mode === "slow") {
  setInterval(() => {}, 1000);
} else if (oneShot) {
  if (mode === "dies") dieHalfway();
  else if (mode === "nonsense") line("not json", () => process.exit(0));
  else if (mode === "error") line('{"error":"x","code":"no_such_book"}', () => process.exit(1));
  else line(JSON.stringify({ ok: true, args: argv }), () => process.exit(0));
} else {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (raw) => {
    const msg = JSON.parse(raw);
    if (msg.id === undefined) return; // notification
    if (msg.method === "initialize" && mode === "initerror") {
      return line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "cannot start" } }));
    }
    if (msg.method === "initialize") {
      line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "fake", version: "0" } } }));
      return;
    }
    if (mode === "dies") return dieHalfway();
    if (mode === "nonsense") return line("not json");
    if (mode === "rpcerror") return line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "no such tool" } }));
    if (mode === "toolerror") return line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "book not found" }], isError: true } }));
    const text = mode === "plain" ? "just words" : JSON.stringify({ pid: process.pid, tool: msg.params.name, arguments: msg.params.arguments });
    line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }], isError: false } }));
  });
  rl.on("close", () => process.exit(0));
}
