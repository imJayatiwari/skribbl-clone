// Runs against a running server: create -> join -> start -> draw -> guess -> score
import { io, type Socket } from "socket.io-client";
import assert from "assert";

const URL = process.env.URL ?? "http://localhost:3001";
const next = <T = any>(s: Socket, ev: string, ok: (d: T) => boolean = () => true) =>
  new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error("timeout " + ev)), 8000);
    const h = (d: T) => { if (ok(d)) { clearTimeout(t); s.off(ev, h); res(d); } };
    s.on(ev, h);
  });

const a = io(URL), b = io(URL);
let p = next(a, "state");
a.emit("create_room", { hostName: "A", settings: { rounds: 2, category: "animals" } });
const { roomId } = await p;

p = next(a, "state", (s: any) => s.players.length === 2);
b.emit("join_room", { roomId, playerName: "B" });
await p;

const choosing = next(a, "state", (s: any) => s.phase === "choosing");
const bView = next(b, "state", (s: any) => s.phase === "choosing");
const ready = next(a, "state", (s: any) => s.players[1].ready);
b.emit("toggle_ready");
await ready;
a.emit("start_game");
const word = (await choosing).options[0];
assert.equal((await bView).options.length, 0, "guesser must not see options");

const hidden = next(b, "state", (s: any) => s.phase === "drawing");
a.emit("word_chosen", { word });
assert.ok((await hidden).word.includes("_"), "guesser sees blanks");

const stroke = next(b, "draw_start");
a.emit("draw_start", { x: 1, y: 2, color: "#000", size: 4 });
assert.equal((await stroke).points[0].x, 1);

const scored = next(a, "state", (s: any) => s.phase === "roundEnd");
b.emit("guess", { text: `  ${word.toUpperCase()} ` });
assert.ok((await scored).players.every((x: any) => x.score > 0), "both score");

const second = await next(b, "state", (s: any) => s.phase === "choosing");
assert.equal(second.drawerId, b.id, "turn rotates");

// hidden mode + kick
const h = io(URL), g = io(URL);
p = next(h, "state");
h.emit("create_room", { hostName: "H", settings: { wordMode: "hidden" } });
const room2 = (await p).roomId;
p = next(h, "state", (s: any) => s.players.length === 2);
g.emit("join_room", { roomId: room2, playerName: "G" });
await p;
p = next(h, "state", (s: any) => s.players[1].ready);
g.emit("toggle_ready");
await p;
p = next(h, "state", (s: any) => s.phase === "choosing");
const gDraw = next(g, "state", (s: any) => s.phase === "drawing");
h.emit("start_game");
h.emit("word_chosen", { word: (await p).options[0] });
assert.equal((await gDraw).word, "Hidden word");
const kicked = next(g, "kicked");
h.emit("kick", { playerId: g.id });
await kicked;
h.close(); g.close();

// votekick: needs 2 of the other 2 players
const [x, y, z] = [io(URL), io(URL), io(URL)];
p = next(x, "state");
x.emit("create_room", { hostName: "X", avatar: "🦊" });
const s3 = await p;
assert.equal(s3.players[0].avatar, "🦊");
for (const [sock, name, n] of [[y, "Y", 2], [z, "Z", 3]] as const) {
  p = next(x, "state", (s: any) => s.players.length === n);
  sock.emit("join_room", { roomId: s3.roomId, playerName: name });
  await p;
}
p = next(x, "state", (s: any) => s.players[2].votes.length === 1);
y.emit("vote_kick", { playerId: z.id });
await p;
const out = next(z, "kicked");
x.emit("vote_kick", { playerId: z.id });
await out;
x.close(); y.close(); z.close();

console.log("SMOKE TEST PASSED");
a.close(); b.close(); process.exit(0);
