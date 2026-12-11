// Stand-in for voxcarrel-mcp in tests. Behaviour is chosen with FAKE_MODE:
// good, slow (never answers), dies (exits after half a line), nonsense (prints "not json"),
// exit2 (one-shot: exits 2 silently), split (session: answers in two chunks), transcriptdies (library: exits when asked for search_transcripts),
// error (prints a helper error and exits 1), toolerror, rpcerror and initerror (session only).
// FAKE_LIBRARY=1 makes it answer like the app (books, highlights, series, transcripts); FAKE_MODE=notranscript, nothingtranscribed,
// transcriptsoff or locked then refuse search_transcripts with the app's sentence. FAKE_PIDFILE, when set, receives this process id.
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const mode = process.env.FAKE_MODE ?? "good";
const argv = process.argv.slice(2);
if (process.env.FAKE_PIDFILE) writeFileSync(process.env.FAKE_PIDFILE, String(process.pid));

const books = [
  { id: 1, title: "First", authors: ["Ann Author"], series: "Saga", series_number: "1", status: "finished", owned_as: ["audiobook file"], library: "Main" },
  { id: 2, title: "Second", authors: ["Ann Author"], series: "Saga", series_number: "2", status: "finished", owned_as: [], library: "Main" },
  { id: 3, title: "Third", authors: ["Ann Author"], series: "Saga", series_number: "3", status: "unread", rating: 4, owned_as: ["audiobook file", "Audible (audiobook)"], cover: "/covers/3.jpg", library: "Main" },
  { id: 4, title: "Fourth", series: "Saga", series_number: "4", status: "finished", owned_as: [], library: "Main" },
  { id: 6, title: "Six", series: "Skip", series_number: "1", status: "in progress", owned_as: [], library: "Main" },
  { id: 7, title: "Seven", series: "Skip", series_number: "2", status: "finished", owned_as: [], library: "Main" },
  { id: 8, title: "Eight", series: "Skip", series_number: "3", status: "unread", owned_as: [], library: "Main" },
  { id: 9, title: "Nine", status: "in progress", owned_as: [] },
];

// Same shape as the app's brief(): no "library" key.
function brief(b) {
  const { library, ...rest } = b;
  return rest;
}

function libraryOneShot() {
  const at = (flag) => argv.indexOf(flag);
  if (at("--plugin-status") >= 0) return { api: 1, version: "1.0.2", pro: true, transcripts: false, library: true };
  if (at("--book") >= 0) {
    const b = books.find((x) => x.id === Number(argv[at("--book") + 1]));
    return b ?? { error: "No such book.", code: "no_such_book" };
  }
  const words = argv.slice(at("--find") + 1).join(" ");
  if (words === "echo") return { books: [{ id: 1, title: argv.join("|"), status: "unread", owned_as: [], library: "Main" }] };
  const ws = words.toLowerCase().split(/\s+/);
  return { books: books.filter((b) => ws.some((w) => (b.title + " " + (b.series ?? "")).toLowerCase().includes(w.toLowerCase()))) };
}

function libraryTool(name, args) {
  if (name === "book_highlights") {
    if (args.id === 5) return { book: "Five", count: 3, highlights: [{ text: "", note: "only a note", from: "Kindle" }, { text: "", from: "Kindle" }, { text: "real" }] };
    if (args.id === 4) return { book: "Fourth", count: 1, highlights: [{ text: "Another passage in four", from: "Kindle" }] };
    return { book: "Third", count: 2, highlights: [{ text: "First passage", from: "Kindle", note: "my note" }, { text: "Second passage", from: "Audible" }] };
  }
  if (name === "search_transcripts") {
    // The app honours "id"; this one does not, so the client's own filter is tested.
    return {
      count: 2, shown: 2,
      passages: [
        { bookId: 3, title: "Third", time: "1:02:03", seconds: 3723, passage: "Spoken in three", file: 1 },
        { bookId: 4, title: "Fourth", time: "0:00:09", seconds: 9, passage: "Spoken in four", file: 1 },
      ],
    };
  }
  if (name === "series") {
    const list = books.filter((b) => b.series === args.name).map(brief);
    return { name: args.name, books: list, checked_against_audible: false };
  }
  return null;
}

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
  else if (mode === "exit2") process.exit(2);
  else if (mode === "nonsense") line("not json", () => process.exit(0));
  else if (mode === "error") line('{"error":"x","code":"no_such_book"}', () => process.exit(1));
  else if (process.env.FAKE_LIBRARY) {
    const answer = libraryOneShot();
    line(JSON.stringify(answer), () => process.exit(answer.error ? 1 : 0));
  } else line(JSON.stringify({ ok: true, args: argv }), () => process.exit(0));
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
    if (mode === "split") {
      const whole = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: JSON.stringify({ pid: process.pid, tool: msg.params.name, arguments: msg.params.arguments }) }], isError: false } });
      const cut = Math.floor(whole.length / 2);
      process.stdout.write(whole.slice(0, cut));
      setTimeout(() => process.stdout.write(whole.slice(cut) + "\n"), 60);
      return;
    }
    if (mode === "nonsense") return line("not json");
    if (mode === "rpcerror") return line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "no such tool" } }));
    if (mode === "toolerror") return line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "book not found" }], isError: true } }));
    if (process.env.FAKE_LIBRARY) {
      const refusals = {
        notranscript: "The library has no transcript for a book with the id 3. Use search_transcripts to see what is transcribed.",
        nothingtranscribed: "Nothing in this library has been transcribed yet. The owner can transcribe audiobooks in VoxCarrel.",
        transcriptsoff: "The owner has not turned on transcripts for assistants. It is a switch in VoxCarrel, under Settings > Highlights.",
        locked: "Transcripts are part of VoxCarrel Pro, and no licence on this Mac unlocks them.",
      };
      if (mode === "transcriptdies" && msg.params.name === "search_transcripts") return process.exit(1);
      if (refusals[mode] && msg.params.name === "search_transcripts") {
        return line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: refusals[mode] }], isError: true } }));
      }
      const answer = libraryTool(msg.params.name, msg.params.arguments ?? {});
      return line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: JSON.stringify(answer) }], isError: false } }));
    }
    const text = mode === "plain" ? "just words" : JSON.stringify({ pid: process.pid, tool: msg.params.name, arguments: msg.params.arguments });
    line(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }], isError: false } }));
  });
  rl.on("close", () => process.exit(0));
}
