const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 5500;
const COLS = 48;
const ROWS = 48;
const COLORS = ["#2e9fdf", "#ffce3e", "#ef5d78", "#7f72dc", "#4ec5b3", "#f58ac7", "#91dd69", "#ff9f43"];
const rooms = new Map();

const mimeTypes = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json"
};

const server = http.createServer((req, res) => {
  const requestPath = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const filePath = path.join(__dirname, requestPath.replace(/^[/\\\\]+/, ""));
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream" });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

function makeRoom(code) {
  const ownerGrid = Array.from({ length: ROWS }, () => Array(COLS).fill(-1));
  return { code, players: new Map(), ownerGrid, nextId: 1 };
}

function randomSpot(room) {
  for (let i = 0; i < 100; i++) {
    const x = 4 + Math.floor(Math.random() * (COLS - 8));
    const y = 4 + Math.floor(Math.random() * (ROWS - 8));
    if (room.ownerGrid[y][x] === -1) return { x, y };
  }
  return { x: 4 + Math.floor(Math.random() * (COLS - 8)), y: 4 + Math.floor(Math.random() * (ROWS - 8)) };
}

function claimHome(room, player) {
  for (let y = player.y - 2; y <= player.y + 2; y++) {
    for (let x = player.x - 2; x <= player.x + 2; x++) {
      if (x >= 0 && x < COLS && y >= 0 && y < ROWS) room.ownerGrid[y][x] = player.id;
    }
  }
}

function joinRoom(ws, message) {
  const code = String(message.room || "arena").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "ARENA";
  if (!rooms.has(code)) rooms.set(code, makeRoom(code));
  const room = rooms.get(code);
  if (room.players.size >= 16) {
    ws.send(JSON.stringify({ type: "error", message: "This room is full." }));
    return;
  }

  const spot = randomSpot(room);
  const id = room.nextId++;
  const player = {
    id,
    name: String(message.name || "Player").trim().slice(0, 12) || "Player",
    color: COLORS[(id - 1) % COLORS.length],
    x: spot.x,
    y: spot.y,
    dx: 1,
    dy: 0,
    nextDx: 1,
    nextDy: 0,
    trail: [],
    alive: true
  };
  claimHome(room, player);
  room.players.set(ws, player);
  ws.roomCode = code;
  ws.send(JSON.stringify({ type: "joined", id, room: code }));
  broadcastLobby(room);
}

function broadcastLobby(room) {
  broadcast(room, {
    type: "lobby",
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, alive: p.alive }))
  });
}

function broadcast(room, payload) {
  const data = JSON.stringify(payload);
  for (const ws of room.players.keys()) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
}

function owned(room, player, x, y) {
  return room.ownerGrid[y]?.[x] === player.id;
}

function captureTrail(room, player) {
  if (!player.trail.length) return;
  const trailSet = new Set(player.trail.map(v => `${v.x},${v.y}`));
  const visited = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  const stack = [];

  for (let x = 0; x < COLS; x++) {
    stack.push([x, 0], [x, ROWS - 1]);
  }
  for (let y = 0; y < ROWS; y++) {
    stack.push([0, y], [COLS - 1, y]);
  }

  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS || visited[y][x]) continue;
    if (trailSet.has(`${x},${y}`) || room.ownerGrid[y][x] === player.id) continue;
    visited[y][x] = true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      stack.push([x + dx, y + dy]);
    }
  }

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (trailSet.has(`${x},${y}`) || (!visited[y][x] && room.ownerGrid[y][x] !== player.id)) {
        room.ownerGrid[y][x] = player.id;
      }
    }
  }
  player.trail = [];
}

function movePlayer(room, player) {
  if (!player.alive) return;
  player.dx = player.nextDx;
  player.dy = player.nextDy;
  const nx = player.x + player.dx;
  const ny = player.y + player.dy;
  if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
    player.nextDx = -player.dx;
    player.nextDy = -player.dy;
    return;
  }
  player.x = nx;
  player.y = ny;
  if (!owned(room, player, nx, ny)) player.trail.push({ x: nx, y: ny });
  else if (player.trail.length) captureTrail(room, player);
}

function checkCollisions(room) {
  const players = [...room.players.values()].filter(p => p.alive);
  for (const player of players) {
    for (const other of players) {
      if (player.id === other.id) continue;
      if (player.x === other.x && player.y === other.y) {
        if (!owned(room, player, player.x, player.y) || !owned(room, other, other.x, other.y)) {
          player.alive = false;
          other.alive = false;
        }
      }
      if (other.trail.some(v => v.x === player.x && v.y === player.y)) player.alive = false;
    }
  }
}

function statePayload(room) {
  const players = [...room.players.values()].map(p => ({
    id: p.id,
    name: p.name,
    color: p.color,
    x: p.x,
    y: p.y,
    trail: p.trail,
    alive: p.alive
  }));
  return { type: "state", ownerGrid: room.ownerGrid, players };
}

wss.on("connection", ws => {
  ws.on("message", raw => {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (message.type === "join") joinRoom(ws, message);
    if (message.type === "direction" && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      const player = room?.players.get(ws);
      if (!player || !player.alive) return;
      if (message.dx === -player.dx && message.dy === -player.dy) return;
      player.nextDx = message.dx;
      player.nextDy = message.dy;
    }
  });
  ws.on("close", () => {
    if (!ws.roomCode) return;
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    room.players.delete(ws);
    if (room.players.size === 0) rooms.delete(ws.roomCode);
    else broadcastLobby(room);
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    const players = [...room.players.values()];
    players.forEach(player => movePlayer(room, player));
    checkCollisions(room);
    broadcast(room, statePayload(room));
  }
}, 90);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Paper Arena listening on port ${PORT}`);
});
