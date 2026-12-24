# Scribble Game (skribbl.io clone)

**Live URL:** https://skribbl-clone-o25b.onrender.com/

## Run locally (Node 20+)
    npm install
    npm run build
    npm start          # open http://localhost:3001
    npm test           # in a second terminal, while the server runs

## Deploy on Render (Web Service)
- Build command: `npm install && npm run build`
- Start command: `npm start`

## Stack
React + TypeScript + Vite, HTML5 Canvas, Node.js + Express, Socket.IO.

## Architecture
- One Node server serves the built React app and the WebSocket connection.
- `server/index.ts`: maps socket events to rooms.
- `server/Room.ts`: `Room` class holds players, turn queue, timer, word, strokes and scores.
  Phases: lobby -> choosing -> drawing -> roundEnd -> (next turn) -> gameOver.
- The server is authoritative. Each player receives a personal `state` event, so guessers
  never receive the word, only blanks and hints.

## Drawing sync
Pointer events are converted to 800x600 coordinates. The drawer sends `draw_start` and
`draw_move`; the server checks the sender is the drawer, stores the stroke and broadcasts it.
Undo and clear resend the stroke list. Late joiners receive the same list.

## Scoring and word matching
Guess is trimmed and compared case-insensitively (exact match, no partial credit).
Guesser gets 50 + up to 100 based on time left; drawer gets 25 per correct guess.

## Room features
Ready-up before start, Normal/Hidden word mode, word categories, host kick, votekick (majority of other players), emoji avatars.

## Events
Client to server: create_room, join_room, join_public, start_game, word_chosen, guess,
draw_start, draw_move, draw_undo, canvas_clear, toggle_ready, kick, vote_kick.
Server to client: state, time, chat, canvas, draw_start, draw_move, error_msg, kicked.
(A single `state` event replaces separate round_start / round_end / game_over events.)

## Limitations
Rooms live in memory (lost on restart). No reconnect, ban or custom words.
