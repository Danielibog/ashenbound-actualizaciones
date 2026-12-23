// Servidor de partidas en línea de Ashenbound: une a dos jugadores por un código
// de sala y les reenvía los mensajes. No juega ni guarda nada: la partida la
// calcula el dispositivo que la crea (igual que en red local).
//
// Protocolo (WebSocket, texto JSON):
//   cliente -> servidor  {"op":"queue"}                     busca oponente (emparejamiento)
//                        {"op":"unqueue"}                   deja de buscar
//                        {"op":"create"}                    crea sala privada
//                        {"op":"join","code":"ABCDE"}       se une
//                        {"op":"msg","d":{...}}             mensaje para el rival
//   servidor -> cliente  {"op":"queued"}
//                        {"op":"matched","role":"host"|"guest"}  (el que esperaba es el anfitrión)
//                        {"op":"created","code":"ABCDE"}
//                        {"op":"joined"}                    (al que se une)
//                        {"op":"peer_joined"}               (al creador)
//                        {"op":"msg","d":{...}}
//                        {"op":"peer_left"}
//                        {"op":"error","reason":"..."}
"use strict";
const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT || 8080);
const MAX_MESSAGE_BYTES = 64 * 1024;
const WAITING_ROOM_MS = 15 * 60 * 1000;   // una sala sin rival se cierra a los 15 min
const PING_MS = 25 * 1000;
const MAX_ROOMS = 500;
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sin I ni O para no confundir
const PROTOCOL = "ashenbound-1";

const rooms = new Map(); // código -> {host, guest, created}
let waiting = null;       // jugador que busca oponente

function makeCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < 5; i++) code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    if (!rooms.has(code)) return code;
  }
  return null;
}

function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function unqueue(ws) {
  if (waiting === ws) waiting = null;
}

function leave(ws) {
  unqueue(ws);
  const code = ws.roomCode;
  if (!code) return;
  ws.roomCode = null;
  const room = rooms.get(code);
  if (!room) return;
  const other = room.host === ws ? room.guest : room.host;
  rooms.delete(code);
  if (other) {
    other.roomCode = null;
    send(other, { op: "peer_left" });
  }
}

function handle(ws, raw) {
  let message;
  try { message = JSON.parse(raw); } catch { return send(ws, { op: "error", reason: "Mensaje no válido." }); }
  if (!message || typeof message !== "object") return;
  switch (message.op) {
    case "queue": {
      if (ws.roomCode) return send(ws, { op: "error", reason: "Ya estás en una partida." });
      if (waiting === ws) return send(ws, { op: "queued" });
      if (waiting && waiting.readyState === waiting.OPEN) {
        const host = waiting;
        waiting = null;
        const code = makeCode();
        if (!code) return send(ws, { op: "error", reason: "No se pudo crear la partida." });
        rooms.set(code, { host, guest: ws, created: Date.now() });
        host.roomCode = code;
        ws.roomCode = code;
        send(host, { op: "matched", role: "host" });
        return send(ws, { op: "matched", role: "guest" });
      }
      waiting = ws;
      return send(ws, { op: "queued" });
    }
    case "unqueue":
      unqueue(ws);
      return;
    case "create": {
      if (ws.roomCode) return send(ws, { op: "error", reason: "Ya estás en una sala." });
      if (rooms.size >= MAX_ROOMS) return send(ws, { op: "error", reason: "El servidor está lleno. Prueba en un rato." });
      const code = makeCode();
      if (!code) return send(ws, { op: "error", reason: "No se pudo crear la sala." });
      rooms.set(code, { host: ws, guest: null, created: Date.now() });
      ws.roomCode = code;
      return send(ws, { op: "created", code });
    }
    case "join": {
      if (ws.roomCode) return send(ws, { op: "error", reason: "Ya estás en una sala." });
      const code = String(message.code || "").trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return send(ws, { op: "error", reason: "No hay ninguna partida con ese código." });
      if (room.guest) return send(ws, { op: "error", reason: "Esa partida ya tiene dos jugadores." });
      room.guest = ws;
      ws.roomCode = code;
      send(ws, { op: "joined" });
      return send(room.host, { op: "peer_joined" });
    }
    case "msg": {
      const room = rooms.get(ws.roomCode);
      if (!room || !room.guest) return;
      const other = room.host === ws ? room.guest : room.host;
      return send(other, { op: "msg", d: message.d });
    }
    case "leave":
      return leave(ws);
    default:
      return send(ws, { op: "error", reason: "Operación desconocida." });
  }
}

const server = http.createServer((req, res) => {
  // Comprobación de salud para el alojamiento.
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end(`Ashenbound en línea · partidas: ${rooms.size} · buscando: ${waiting ? 1 : 0}\n`);
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE_BYTES });
wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.roomCode = null;
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("message", (data, isBinary) => {
    if (isBinary) return;
    handle(ws, data.toString("utf8"));
  });
  ws.on("close", () => leave(ws));
  ws.on("error", () => leave(ws));
  send(ws, { op: "hello", protocol: PROTOCOL });
});

const timer = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.guest && now - room.created > WAITING_ROOM_MS) {
      send(room.host, { op: "error", reason: "Nadie se unió a tiempo. Crea la partida de nuevo." });
      room.host.roomCode = null;
      rooms.delete(code);
    }
  }
}, PING_MS);
wss.on("close", () => clearInterval(timer));

server.listen(PORT, () => console.log(`Ashenbound en línea escuchando en el puerto ${PORT}`));
