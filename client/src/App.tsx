import { useEffect, useRef, useState } from "react";
import { socket } from "./socket";
import Canvas from "./Canvas";

type Player = { id: string; name: string; score: number; guessed: boolean; ready: boolean; avatar: string; votes: string[] };
type State = {
  roomId: string; you: string; hostId: string; phase: string; round: number;
  drawerId: string; players: Player[]; timeLeft: number; word: string; options: string[];
  settings: { rounds: number; maxPlayers: number };
};
type Msg = { name: string; text: string; kind: string };

const FIELDS = [
  ["maxPlayers", "Max players", 2, 20], ["rounds", "Rounds", 2, 10],
  ["drawTime", "Draw time (sec)", 15, 240], ["wordCount", "Word choices", 1, 5],
  ["hints", "Hints", 0, 5],
] as const;

const AVATARS = ["🐱","🐶","🦊","🐼","🐸","🦁","🐵","🐧"];

export default function App() {
  const [state, setState] = useState<State | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [time, setTime] = useState(0);
  const [error, setError] = useState(location.search.includes("kicked") ? "You were removed from the room." : "");
  const [name, setName] = useState("");
  const [code, setCode] = useState(new URLSearchParams(location.search).get("room") ?? "");
  const [avatar, setAvatar] = useState(AVATARS[0]);
  const [settings, setSettings] = useState({ maxPlayers: 8, rounds: 3, drawTime: 80, wordCount: 3, hints: 2, isPublic: false, wordMode: "normal", category: "all" });
  const [text, setText] = useState("");
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    socket.on("state", (s: State) => { setState(s); setTime(s.timeLeft); setError(""); });
    socket.on("time", setTime);
    socket.on("chat", (m: Msg) => setMessages((all) => [...all.slice(-99), m]));
    socket.on("error_msg", setError);
    socket.on("disconnect", () => { setState(null); setMessages([]); setError("Disconnected. Please join again."); });
    socket.on("kicked", () => location.assign("/?kicked=1"));
    return () => { socket.removeAllListeners(); };
  }, []);
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [messages]);

  if (!state) {
    return (
      <main className="home">
        <h1>Scribble Game</h1>
        <input placeholder="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
        <div className="avatars">
          {AVATARS.map((a) => (
            <button key={a} className={a === avatar ? "on" : ""} onClick={() => setAvatar(a)}>{a}</button>
          ))}
        </div>
        <div className="row">
          <input placeholder="Room code" value={code} onChange={(e) => setCode(e.target.value)} />
          <button disabled={!name.trim() || !code.trim()} onClick={() => socket.emit("join_room", { roomId: code, playerName: name, avatar })}>Join</button>
        </div>
        <button disabled={!name.trim()} onClick={() => socket.emit("join_public", { playerName: name, avatar })}>Join public game</button>
        <h3>Create a room</h3>
        {FIELDS.map(([key, label, min, max]) => (
          <label key={key}>{label}
            <input type="number" min={min} max={max} value={settings[key]}
              onChange={(e) => setSettings({ ...settings, [key]: +e.target.value })} />
          </label>
        ))}
        <label>Word mode
          <select value={settings.wordMode} onChange={(e) => setSettings({ ...settings, wordMode: e.target.value })}>
            <option value="normal">Normal</option><option value="hidden">Hidden</option>
          </select>
        </label>
        <label>Category
          <select value={settings.category} onChange={(e) => setSettings({ ...settings, category: e.target.value })}>
            {["all", "animals", "food", "vehicles", "objects", "nature", "actions"].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Public room
          <input type="checkbox" checked={settings.isPublic} onChange={(e) => setSettings({ ...settings, isPublic: e.target.checked })} />
        </label>
        <button disabled={!name.trim()} onClick={() => socket.emit("create_room", { hostName: name, settings, avatar })}>Create room</button>
        <p className="error">{error}</p>
      </main>
    );
  }

  const isHost = state.you === state.hostId;
  const isDrawer = state.you === state.drawerId;
  const drawer = state.players.find((p) => p.id === state.drawerId)?.name;
  const ranking = [...state.players].sort((a, b) => b.score - a.score);
  const waiting = state.phase === "lobby" || state.phase === "gameOver";
  const allReady = state.players.every((p) => p.id === state.hostId || p.ready);
  const me = state.players.find((p) => p.id === state.you);
  const link = `${location.origin}/?room=${state.roomId}`;
  const winners = ranking.filter((p) => p.score === ranking[0]?.score).map((p) => p.name).join(", ");

  return (
    <main className="game">
      <header>
        <b>Room {state.roomId}</b>
        <button onClick={() => navigator.clipboard.writeText(link)}>Copy invite link</button>
        {state.phase !== "lobby" && state.phase !== "gameOver" && (
          <span>Round {state.round}/{state.settings.rounds} · ⏱ {time}s</span>
        )}
      </header>

      <aside>
        {ranking.map((p) => (
          <div key={p.id} className={p.guessed ? "guessed" : ""}>
            {p.id === state.drawerId ? "✏️ " : ""}{p.avatar} {p.name}{p.id === state.you ? " (you)" : ""} <b>{p.score}</b>
            {waiting && p.id !== state.hostId && <span> {p.ready ? "✅ Ready" : "⏳"}</span>}
            {isHost && p.id !== state.you && (
              <button className="kick" onClick={() => socket.emit("kick", { playerId: p.id })}>Kick</button>
            )}
            {!isHost && p.id !== state.you && p.id !== state.hostId && state.players.length > 2 && (
              <button className="kick" disabled={p.votes.includes(state.you)}
                onClick={() => socket.emit("vote_kick", { playerId: p.id })}>Votekick</button>
            )}
          </div>
        ))}
      </aside>

      <section>
        {(state.phase === "lobby" || state.phase === "gameOver") && (
          <div className="panel">
            <h2>{state.phase === "lobby" ? "Lobby" : `Winner: ${winners} 🏆`}</h2>
            {isHost ? (
              <button disabled={state.players.length < 2 || !allReady} onClick={() => socket.emit("start_game")}>
                {state.players.length < 2 ? "Waiting for players..." : !allReady ? "Waiting for everyone to be ready" : state.phase === "lobby" ? "Start game" : "Play again"}
              </button>
            ) : (
              <>
                <button onClick={() => socket.emit("toggle_ready")}>{me?.ready ? "Not ready" : "I'm ready"}</button>
                <p>Waiting for host to start...</p>
              </>
            )}
          </div>
        )}
        {state.phase === "choosing" && (
          <div className="panel">
            {isDrawer ? (
              <>
                <h2>Choose a word</h2>
                {state.options.map((w) => <button key={w} onClick={() => socket.emit("word_chosen", { word: w })}>{w}</button>)}
              </>
            ) : <h2>{drawer} is choosing a word...</h2>}
          </div>
        )}
        {(state.phase === "drawing" || state.phase === "roundEnd") && <h2 className="word">{state.word}</h2>}
        <Canvas canDraw={isDrawer && state.phase === "drawing"} />
      </section>

      <div className="chat">
        <div className="log">
          {messages.map((m, i) => (
            <p key={i} className={m.kind}>{m.name && <b>{m.name}: </b>}{m.text}</p>
          ))}
          <div ref={chatEnd} />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); socket.emit("guess", { text }); setText(""); }}>
          <input placeholder="Type your guess..." value={text} maxLength={100} onChange={(e) => setText(e.target.value)} />
          <button>Send</button>
        </form>
      </div>
    </main>
  );
}
