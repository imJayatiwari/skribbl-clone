import { io } from "socket.io-client";
// In development the server runs on 3001; in production it serves this page itself.
export const socket = import.meta.env.DEV ? io("http://localhost:3001") : io();
