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
a.emit("create_room", { hostName: "A", settings: { rounds: 2 } });
const { roomId } = await p;

p = next(a, "state", (s: any) => s.players.length === 2);
b.emit("join_room", { roomId, playerName: "B" });
await p;

const choosing = next(a, "state", (s: any) => s.phase === "choosing");
const bView = next(b, "state", (s: any) => s.phase === "choosing");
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

console.log("SMOKE TEST PASSED");
a.close(); b.close(); process.exit(0);
