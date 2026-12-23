// Prueba del servidor de salas: node test.js
"use strict";
const { spawn } = require("child_process");
const WebSocket = require("ws");
const assert = require("assert");
const PORT = 18080 + Math.floor(Math.random() * 1000);
const server = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });

function client() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    ws.queue = []; ws.waiters = [];
    ws.on("message", (d) => {
      const m = JSON.parse(d.toString());
      const w = ws.waiters.shift();
      if (w) w(m); else ws.queue.push(m);
    });
    ws.next = () => new Promise((r) => { const m = ws.queue.shift(); if (m) r(m); else ws.waiters.push(r); });
    ws.on("open", () => resolve(ws));
    ws.on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await sleep(500);
  const a = await client(), b = await client(), c = await client();
  for (const ws of [a, b, c]) assert.equal((await ws.next()).op, "hello");
  a.send(JSON.stringify({ op: "create" }));
  const created = await a.next();
  assert.equal(created.op, "created"); assert.match(created.code, /^[A-Z]{5}$/);
  c.send(JSON.stringify({ op: "join", code: "ZZZZZ" }));
  assert.equal((await c.next()).op, "error", "código inexistente");
  b.send(JSON.stringify({ op: "join", code: created.code.toLowerCase() }));
  assert.equal((await b.next()).op, "joined");
  assert.equal((await a.next()).op, "peer_joined");
  c.send(JSON.stringify({ op: "join", code: created.code }));
  assert.equal((await c.next()).op, "error", "sala llena");
  b.send(JSON.stringify({ op: "msg", d: { type: "hello", n: 1 } }));
  assert.deepEqual(await a.next(), { op: "msg", d: { type: "hello", n: 1 } });
  a.send(JSON.stringify({ op: "msg", d: { type: "state", n: 2 } }));
  assert.deepEqual(await b.next(), { op: "msg", d: { type: "state", n: 2 } });
  b.close();
  assert.equal((await a.next()).op, "peer_left");
  a.close(); c.close();
  // Emparejamiento: el primero que espera es el anfitrión.
  const d = await client(), e = await client();
  for (const ws of [d, e]) assert.equal((await ws.next()).op, "hello");
  d.send(JSON.stringify({ op: "queue" }));
  assert.equal((await d.next()).op, "queued");
  e.send(JSON.stringify({ op: "queue" }));
  assert.deepEqual(await d.next(), { op: "matched", role: "host" });
  assert.deepEqual(await e.next(), { op: "matched", role: "guest" });
  e.send(JSON.stringify({ op: "msg", d: { x: 1 } }));
  assert.deepEqual(await d.next(), { op: "msg", d: { x: 1 } });
  // Quien deja de buscar no se empareja.
  const f = await client(), g = await client();
  for (const ws of [f, g]) assert.equal((await ws.next()).op, "hello");
  f.send(JSON.stringify({ op: "queue" })); assert.equal((await f.next()).op, "queued");
  f.close(); await sleep(200);
  g.send(JSON.stringify({ op: "queue" })); assert.equal((await g.next()).op, "queued", "el que se fue ya no espera");
  d.close(); e.close(); g.close();
  console.log("Servidor de salas: todas las pruebas correctas");
  server.kill(); process.exit(0);
})().catch((e) => { console.error(e); server.kill(); process.exit(1); });
