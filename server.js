// Sky Blades multiplayer server
// Install: npm install
// Run: npm start
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const MAX_PLAYERS = 8;
const rooms = new Map();
const tokens = new Map();
let nextId = 1;

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
  catch { res.writeHead(400); return res.end("Bad request"); }
  if (pathname === "/") pathname = "/index.html";
  const file = path.resolve(PUBLIC_DIR, "." + pathname);
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== path.join(PUBLIC_DIR, "index.html")) {
    res.writeHead(403); return res.end("Forbidden");
  }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    fs.createReadStream(file).pipe(res);
  });
});

const wss = new WebSocketServer({ server });
const now = () => Date.now();
const send = (p, data) => {
  if (p.ws && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(data));
};
const broadcast = (room, data) => {
  for (const p of room.players.values()) send(p, data);
};
const safeName = value => String(value || "Player").replace(/[^\w -]/g, "").trim().slice(0, 14) || "Player";
const badWords = /\b(fuck\w*|shit\w*|bitch\w*|asshole|cunt|nigg\w*|fag\w*)\b/gi;
const cleanChat = value => String(value || "").replace(/[<>]/g, "").trim().slice(0, 120).replace(badWords, "****");
const makeCode = () => {
  let code;
  do {
    code = Array.from({length: 5}, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[crypto.randomInt(32)]).join("");
  } while (rooms.has(code));
  return code;
};
const makeRoom = isPrivate => {
  const room = { code: makeCode(), isPrivate, players: new Map() };
  rooms.set(room.code, room);
  return room;
};
const roster = room => broadcast(room, {
  type: "roster",
  players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths }))
});
const system = (room, message) => broadcast(room, { type: "system", message });

const spawnPoints = [
  [0, 1, 0], [10, 1, 0], [-10, 1, 0], [0, 1, 10],
  [0, 1, -10], [7, 1, 7], [-7, 1, -7], [7, 1, -7]
];
function spawn(p) {
  const point = spawnPoints[crypto.randomInt(spawnPoints.length)];
  Object.assign(p, { x: point[0], y: point[1], z: point[2], yaw: Math.PI, hp: 100, alive: true, invulnerableUntil: now() + 1800, lastMove: now() });
  send(p, { type: "spawn", x: p.x, y: p.y, z: p.z, hp: p.hp });
}
function leave(p) {
  const room = p.room;
  if (!room) return;
  room.players.delete(p.id);
  p.room = null;
  if (!room.players.size) rooms.delete(room.code);
  else {
    system(room, `${p.name} left the room.`);
    roster(room);
  }
}
function join(p, room) {
  if (room.players.size >= MAX_PLAYERS) return send(p, { type: "error", message: "That room is full (8 players maximum)." });
  if (p.room === room) return;
  leave(p);
  p.room = room;
  room.players.set(p.id, p);
  p.kills = 0; p.deaths = 0; p.sword = "classic"; p.lastSwing = 0; p.lastAbility = 0;
  spawn(p);
  send(p, { type: "joined", code: room.code, isPrivate: room.isPrivate, id: p.id, maxPlayers: MAX_PLAYERS });
  system(room, `${p.name} joined the room.`);
  roster(room);
}
function eliminate(victim, attacker) {
  if (!victim.alive) return;
  victim.alive = false;
  victim.deaths++;
  if (attacker && attacker !== victim) attacker.kills++;
  const room = victim.room;
  if (room) {
    broadcast(room, { type: "eliminated", victimId: victim.id, victimName: victim.name, attackerId: attacker && attacker !== victim ? attacker.id : null, attackerName: attacker && attacker !== victim ? attacker.name : null });
    roster(room);
  }
  setTimeout(() => {
    if (victim.room === room && room && room.players.has(victim.id)) spawn(victim);
  }, 2800);
}
const swords = {
  classic: { damage: 24, range: 4.1, cooldown: 650, knockback: 10, abilityCooldown: 6500 },
  heavy:   { damage: 38, range: 4.5, cooldown: 1150, knockback: 17, abilityCooldown: 9000 },
  swift:   { damage: 14, range: 3.5, cooldown: 300, knockback: 6, abilityCooldown: 7000 }
};

wss.on("connection", ws => {
  let player = null;
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const time = now();

    if (msg.type === "hello") {
      const old = typeof msg.token === "string" ? tokens.get(msg.token) : null;
      if (old) {
        player = old;
        clearTimeout(player.disconnectTimer);
        player.ws = ws;
        send(player, { type: "welcome", id: player.id, token: player.token, resumed: true });
        if (player.room) {
          send(player, { type: "joined", code: player.room.code, isPrivate: player.room.isPrivate, id: player.id, maxPlayers: MAX_PLAYERS });
          roster(player.room);
        }
        return;
      }
      const id = nextId++;
      player = {
        id, ws, token: crypto.randomBytes(18).toString("hex"),
        name: safeName(msg.name), room: null, x: 0, y: 1, z: 0, yaw: 0,
        hp: 100, alive: false, kills: 0, deaths: 0, sword: "classic",
        lastMove: time, lastSwing: 0, lastAbility: 0
      };
      tokens.set(player.token, player);
      send(player, { type: "welcome", id, token: player.token, resumed: false });
      return;
    }
    if (!player) return;

    switch (msg.type) {
      case "rooms":
        send(player, { type: "rooms", rooms: [...rooms.values()].filter(r => !r.isPrivate).map(r => ({ code: r.code, count: r.players.size, max: MAX_PLAYERS })) });
        break;
      case "quick": {
        const room = [...rooms.values()].find(r => !r.isPrivate && r.players.size < MAX_PLAYERS) || makeRoom(false);
        join(player, room);
        break;
      }
      case "create":
        join(player, makeRoom(!!msg.private));
        break;
      case "join": {
        const room = rooms.get(String(msg.code || "").toUpperCase().trim());
        if (room) join(player, room);
        else send(player, { type: "error", message: "Room code not found." });
        break;
      }
      case "leave":
        leave(player);
        break;
      case "rename":
        player.name = safeName(msg.name);
        if (player.room) roster(player.room);
        break;
      case "sword":
        if (swords[msg.sword]) player.sword = msg.sword;
        break;
      case "move": {
        if (!player.room || !player.alive) break;
        const { x, y, z, yaw } = msg;
        if (![x, y, z, yaw].every(Number.isFinite) || Math.abs(x) > 100 || Math.abs(z) > 100 || y < -30 || y > 40) break;
        const dt = Math.min(Math.max((time - player.lastMove) / 1000, 0), 0.25);
        const maxDistance = (msg.sprinting ? 13 : 8) * dt + 1.2;
        const distance = Math.hypot(x - player.x, z - player.z);
        if (distance > maxDistance) {
          send(player, { type: "correction", x: player.x, y: player.y, z: player.z });
          break;
        }
        player.x = x; player.y = y; player.z = z; player.yaw = yaw;
        player.lastMove = time;
        break;
      }
      case "swing": {
        if (!player.room || !player.alive) break;
        const stats = swords[player.sword] || swords.classic;
        if (time - player.lastSwing < stats.cooldown) break;
        player.lastSwing = time;
        const room = player.room;
        broadcast(room, { type: "swing", id: player.id });
        for (const target of room.players.values()) {
          if (target === player || !target.alive || time < target.invulnerableUntil) continue;
          const dx = target.x - player.x, dz = target.z - player.z;
          const distance = Math.hypot(dx, dz);
          if (distance > stats.range || Math.abs(target.y - player.y) > 2.8 || distance < 0.01) continue;
          const facing = (dx * Math.sin(player.yaw) + dz * Math.cos(player.yaw)) / distance;
          if (facing < 0.15) continue;
          const scale = Math.max(distance, 1);
          const impulse = { x: dx / scale * stats.knockback, z: dz / scale * stats.knockback };
          target.hp = Math.max(0, target.hp - stats.damage);
          send(target, { type: "knockback", x: impulse.x, z: impulse.z, hp: target.hp });
          broadcast(room, { type: "hit", victimId: target.id, hp: target.hp });
          if (target.hp <= 0) eliminate(target, player);
        }
        break;
      }
      case "ability": {
        if (!player.room || !player.alive) break;
        const stats = swords[player.sword] || swords.classic;
        if (time - player.lastAbility < stats.abilityCooldown) break;
        player.lastAbility = time;
        if (player.sword === "classic") {
          send(player, { type: "dash", x: Math.sin(player.yaw) * 11, z: Math.cos(player.yaw) * 11 });
        } else if (player.sword === "swift") {
          send(player, { type: "haste", duration: 2600 });
        } else {
          const room = player.room;
          broadcast(room, { type: "shockwave", id: player.id, x: player.x, z: player.z });
          for (const target of room.players.values()) {
            if (target === player || !target.alive || time < target.invulnerableUntil) continue;
            const dx = target.x - player.x, dz = target.z - player.z, distance = Math.hypot(dx, dz);
            if (distance <= 7 && Math.abs(target.y - player.y) < 3) {
              target.hp = Math.max(0, target.hp - 18);
              send(target, { type: "knockback", x: dx / Math.max(distance, 1) * 13, z: dz / Math.max(distance, 1) * 13, hp: target.hp });
              broadcast(room, { type: "hit", victimId: target.id, hp: target.hp });
              if (target.hp <= 0) eliminate(target, player);
            }
          }
        }
        break;
      }
      case "chat": {
        if (!player.room || time - (player.lastChat || 0) < 700) break;
        player.lastChat = time;
        const text = cleanChat(msg.message);
        if (text) broadcast(player.room, { type: "chat", id: player.id, name: player.name, message: text });
        break;
      }
    }
  });

  ws.on("close", () => {
    if (!player || player.ws !== ws) return;
    player.ws = null;
    player.disconnectTimer = setTimeout(() => {
      if (player.ws) return;
      leave(player);
      tokens.delete(player.token);
    }, 20000);
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    const players = {};
    for (const p of room.players.values()) {
      if (p.alive && p.y < -12) eliminate(p, null);
      players[p.id] = {
        x: p.x, y: p.y, z: p.z, yaw: p.yaw,
        hp: p.hp, alive: p.alive, kills: p.kills, deaths: p.deaths,
        sword: p.sword, name: p.name
      };
    }
    broadcast(room, { type: "state", players });
  }
}, 50);

server.listen(PORT, () => console.log(`Sky Blades listening on ${PORT}`));
