import type { Server } from "socket.io";
import { ALL_WORDS, CATEGORIES } from "./words";

export interface Settings {
  maxPlayers: number; rounds: number; drawTime: number;
  wordCount: number; hints: number; isPublic: boolean;
  wordMode: "normal" | "hidden"; category: string;
}
export interface Player { id: string; name: string; score: number; guessed: boolean; ready: boolean; avatar: string; votes: string[]; }
export interface Stroke { color: string; size: number; points: { x: number; y: number }[]; }
const AVATARS = ["🐱","🐶","🦊","🐼","🐸","🦁","🐵","🐧"];
type Phase = "lobby" | "choosing" | "drawing" | "roundEnd" | "gameOver";

const clamp = (v: unknown, min: number, max: number, def: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

export const parseSettings = (s: Partial<Settings> = {}): Settings => ({
  maxPlayers: clamp(s.maxPlayers, 2, 20, 8),
  rounds: clamp(s.rounds, 2, 10, 3),
  drawTime: clamp(s.drawTime, 15, 240, 80),
  wordCount: clamp(s.wordCount, 1, 5, 3),
  hints: clamp(s.hints, 0, 5, 2),
  isPublic: Boolean(s.isPublic),
  wordMode: s.wordMode === "hidden" ? "hidden" : "normal",
  category: s.category && Object.hasOwn(CATEGORIES, s.category) ? s.category : "all",
});

export class Room {
  players: Player[] = [];
  private phase: Phase = "lobby";
  private round = 0;
  private drawerId = "";
  private queue: string[] = [];      // players still to draw in this round
  private word = "";
  private options: string[] = [];
  private revealed = new Set<number>();
  private strokes: Stroke[] = [];
  private timeLeft = 0;
  private timer?: NodeJS.Timeout;
  private delay?: NodeJS.Timeout;

  constructor(private io: Server, public id: string, public settings: Settings) {}

  get hostId() { return this.players[0]?.id ?? ""; }
  get isJoinable() { return this.players.length < this.settings.maxPlayers; }
  get inLobby() { return this.phase === "lobby"; }

  add(id: string, name: string, avatar?: unknown) {
    this.players.push({ id, name, score: 0, guessed: false, ready: false, votes: [],
      avatar: AVATARS.includes(String(avatar)) ? String(avatar) : AVATARS[0] });
    this.system(`${name} joined`);
    this.sync();
    this.io.to(id).emit("canvas", this.strokes);
  }

  remove(id: string) {
    const p = this.players.find((x) => x.id === id);
    if (!p) return;
    this.players = this.players.filter((x) => x.id !== id);
    this.queue = this.queue.filter((x) => x !== id);
    this.players.forEach((x) => (x.votes = x.votes.filter((v) => v !== id)));
    this.system(`${p.name} left`);
    if (!this.players.length) return this.stopTimers();
    const playing = this.phase !== "lobby" && this.phase !== "gameOver";
    if (playing && this.players.length < 2) return this.finish();
    if (id === this.drawerId && (this.phase === "choosing" || this.phase === "drawing")) return this.endRound();
    if (this.phase === "drawing") this.checkAllGuessed();
    this.sync();
  }

  start(id: string) {
    if (id !== this.hostId || this.players.length < 2) return;
    if (this.phase !== "lobby" && this.phase !== "gameOver") return;
    if (!this.players.slice(1).every((p) => p.ready)) return;
    this.players.forEach((p) => (p.score = 0));
    this.round = 1;
    this.queue = this.players.map((p) => p.id);
    this.nextTurn();
  }

  toggleReady(id: string) {
    const p = this.players.find((x) => x.id === id);
    if (!p || (this.phase !== "lobby" && this.phase !== "gameOver")) return;
    p.ready = !p.ready;
    this.sync();
  }

  // Returns true when more than half of the other players have voted
  voteKick(voterId: string, targetId: string) {
    const voter = this.players.find((p) => p.id === voterId);
    const target = this.players.find((p) => p.id === targetId);
    if (!voter || !target || voter === target || targetId === this.hostId) return false;
    if (this.players.length < 3 || target.votes.includes(voterId)) return false;
    target.votes.push(voterId);
    const needed = Math.floor((this.players.length - 1) / 2) + 1;
    this.system(`${voter.name} voted to kick ${target.name} (${target.votes.length}/${needed})`);
    this.sync();
    return target.votes.length >= needed;
  }

  private nextTurn() {
    this.stopTimers();
    if (!this.queue.length) {
      if (this.round >= this.settings.rounds) return this.finish();
      this.round++;
      this.queue = this.players.map((p) => p.id);
    }
    this.drawerId = this.queue.shift()!;
    this.phase = "choosing";
    this.word = "";
    this.strokes = [];
    this.revealed.clear();
    this.players.forEach((p) => (p.guessed = false));
    this.options = [...(CATEGORIES[this.settings.category] ?? ALL_WORDS)].sort(() => Math.random() - 0.5).slice(0, this.settings.wordCount);
    this.timeLeft = 15;
    this.io.to(this.id).emit("canvas", []);
    this.sync();
    this.tick(() => this.choose(this.drawerId, this.options[0]));
  }

  choose(id: string, word: string) {
    if (this.phase !== "choosing" || id !== this.drawerId || !this.options.includes(word)) return;
    this.stopTimers();
    this.word = word;
    this.phase = "drawing";
    this.timeLeft = this.settings.drawTime;
    this.sync();
    this.tick(() => this.endRound());
  }

  private tick(onEnd: () => void) {
    this.timer = setInterval(() => {
      this.timeLeft--;
      if (this.phase === "drawing") this.maybeHint();
      this.io.to(this.id).emit("time", this.timeLeft);
      if (this.timeLeft <= 0) onEnd();
    }, 1000);
  }

  private maybeHint() {
    const { hints, drawTime, wordMode } = this.settings;
    if (wordMode === "hidden") return;
    const hidden = [...this.word].map((_, i) => i).filter((i) => !this.revealed.has(i));
    const due = Math.floor(((drawTime - this.timeLeft) / drawTime) * (hints + 1));
    if (this.revealed.size < Math.min(due, hints) && hidden.length > 1) {
      this.revealed.add(hidden[Math.floor(Math.random() * hidden.length)]);
      this.sync();
    }
  }

  private mask() {
    if (this.settings.wordMode === "hidden") return "Hidden word";
    return [...this.word].map((c, i) => (this.revealed.has(i) ? c : "_")).join(" ");
  }

  // Returns true if the message was consumed as a correct guess
  message(id: string, text: string) {
    const p = this.players.find((x) => x.id === id);
    const msg = String(text ?? "").trim().slice(0, 100);
    if (!p || !msg) return;
    if (this.phase === "drawing") {
      // drawer and solved players can only talk to each other, so the word is not leaked
      if (id === this.drawerId || p.guessed) {
        this.players
          .filter((x) => x.id === this.drawerId || x.guessed)
          .forEach((x) => this.io.to(x.id).emit("chat", { name: p.name, text: msg, kind: "private" }));
        return;
      }
      if (msg.toLowerCase() === this.word.toLowerCase()) {
        p.guessed = true;
        p.score += 50 + Math.round((this.timeLeft / this.settings.drawTime) * 100);
        const drawer = this.players.find((x) => x.id === this.drawerId);
        if (drawer) drawer.score += 25;
        this.system(`${p.name} guessed the word!`, "correct");
        this.checkAllGuessed();
        this.sync();
        return;
      }
    }
    this.io.to(this.id).emit("chat", { name: p.name, text: msg, kind: "normal" });
  }

  private checkAllGuessed() {
    const guessers = this.players.filter((p) => p.id !== this.drawerId);
    if (guessers.length && guessers.every((p) => p.guessed)) this.endRound();
  }

  private endRound() {
    this.stopTimers();
    this.phase = "roundEnd";
    if (this.word) this.system(`The word was "${this.word}"`);
    this.sync();
    this.delay = setTimeout(() => this.nextTurn(), 4000);
  }

  private finish() {
    this.stopTimers();
    this.phase = "gameOver";
    this.drawerId = "";
    this.players.forEach((p) => (p.ready = false));
    this.sync();
  }

  // ---- drawing: only the current drawer may change the canvas ----
  private canDraw(id: string) { return this.phase === "drawing" && id === this.drawerId; }

  drawStart(id: string, d: { x: number; y: number; color: string; size: number }) {
    if (!this.canDraw(id) || !d) return;
    const stroke = { color: String(d.color), size: clamp(d.size, 1, 40, 4), points: [{ x: +d.x, y: +d.y }] };
    this.strokes.push(stroke);
    this.io.to(this.id).except(id).emit("draw_start", stroke);
  }

  drawMove(id: string, d: { x: number; y: number }) {
    const stroke = this.strokes[this.strokes.length - 1];
    if (!this.canDraw(id) || !stroke || !d) return;
    const point = { x: +d.x, y: +d.y };
    stroke.points.push(point);
    this.io.to(this.id).except(id).emit("draw_move", point);
  }

  undo(id: string) {
    if (!this.canDraw(id)) return;
    this.strokes.pop();
    this.io.to(this.id).emit("canvas", this.strokes);
  }

  clear(id: string) {
    if (!this.canDraw(id)) return;
    this.strokes = [];
    this.io.to(this.id).emit("canvas", this.strokes);
  }

  private system(text: string, kind = "system") {
    this.io.to(this.id).emit("chat", { name: "", text, kind });
  }

  // each player gets their own view, so only the drawer receives the word
  sync() {
    for (const p of this.players) {
      const isDrawer = p.id === this.drawerId;
      const showWord = isDrawer || p.guessed || this.phase === "roundEnd";
      this.io.to(p.id).emit("state", {
        roomId: this.id, you: p.id, hostId: this.hostId, settings: this.settings,
        phase: this.phase, round: this.round, drawerId: this.drawerId,
        players: this.players, timeLeft: this.timeLeft,
        word: showWord ? this.word : this.mask(),
        options: this.phase === "choosing" && isDrawer ? this.options : [],
      });
    }
  }

  stopTimers() {
    clearInterval(this.timer);
    clearTimeout(this.delay);
  }
}
