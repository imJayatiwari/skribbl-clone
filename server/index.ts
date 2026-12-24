import express from "express";
import { createServer } from "http";
import { randomBytes } from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import { Server } from "socket.io";
import { Room, parseSettings } from "./Room";

const app = express();
const http = createServer(app);
const io = new Server(http, { cors: { origin: "http://localhost:5173" } });
const rooms = new Map<string, Room>();

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "../client/dist");
app.use(express.static(dist));
app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));

const removeSocket = (id: string) => {
  const target = io.sockets.sockets.get(id);
  target?.emit("kicked");
  target?.disconnect(true);
};

io.on("connection", (socket) => {
  let room: Room | undefined;
  const cleanName = (n: unknown) => String(n ?? "").trim().slice(0, 16) || "Player";

  const enter = (r: Room, name: unknown, avatar: unknown) => {
    room = r;
    socket.join(r.id);
    r.add(socket.id, cleanName(name), avatar);
  };

  const createRoom = (name: unknown, settings: object, avatar: unknown) => {
    const id = randomBytes(3).toString("hex").toUpperCase();
    const r = new Room(io, id, parseSettings(settings));
    rooms.set(id, r);
    enter(r, name, avatar);
  };

  socket.on("create_room", (d) => { if (!room) createRoom(d?.hostName, d?.settings, d?.avatar); });

  socket.on("join_room", (d) => {
    if (room) return;
    const r = rooms.get(String(d?.roomId ?? "").trim().toUpperCase());
    if (!r) return socket.emit("error_msg", "Room not found");
    if (!r.isJoinable) return socket.emit("error_msg", "Room is full");
    enter(r, d?.playerName, d?.avatar);
  });

  socket.on("join_public", (d) => {
    if (room) return;
    const r = [...rooms.values()].find((x) => x.settings.isPublic && x.isJoinable && x.inLobby);
    if (r) enter(r, d?.playerName, d?.avatar);
    else createRoom(d?.playerName, { isPublic: true }, d?.avatar);
  });

  socket.on("start_game", () => room?.start(socket.id));
  socket.on("toggle_ready", () => room?.toggleReady(socket.id));
  socket.on("kick", (d) => {
    if (!room || socket.id !== room.hostId || d?.playerId === socket.id) return;
    if (!room.players.some((p) => p.id === d?.playerId)) return;
    removeSocket(d.playerId);
  });
  socket.on("vote_kick", (d) => {
    if (room?.voteKick(socket.id, d?.playerId)) removeSocket(d.playerId);
  });
  socket.on("word_chosen", (d) => room?.choose(socket.id, d?.word));
  socket.on("guess", (d) => room?.message(socket.id, d?.text));
  socket.on("draw_start", (d) => room?.drawStart(socket.id, d));
  socket.on("draw_move", (d) => room?.drawMove(socket.id, d));
  socket.on("draw_undo", () => room?.undo(socket.id));
  socket.on("canvas_clear", () => room?.clear(socket.id));

  socket.on("disconnect", () => {
    if (!room) return;
    room.remove(socket.id);
    if (!room.players.length) rooms.delete(room.id);
  });
});

const PORT = Number(process.env.PORT) || 3001;
http.listen(PORT, () => console.log(`Server on ${PORT}`));
