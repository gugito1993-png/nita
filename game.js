const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const startScreen = document.getElementById("start-screen");
const hud = document.getElementById("hud");
const pauseScreen = document.getElementById("pause-screen");
const gameOver = document.getElementById("game-over");
const playerName = document.getElementById("player-name");
const roomCode = document.getElementById("room-code");
const scoreEl = document.getElementById("score");
const rankEl = document.getElementById("rank");
const finalScore = document.getElementById("final-score");
const shareButton = document.getElementById("share-button");

const COLS = 48;
const ROWS = 48;
let ownerGrid = [];
let players = [];
let localId = null;
let socket = null;
let running = false;
let paused = false;
let cellSize = 16;
let camera = { x: 0, y: 0 };

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = innerWidth + "px";
  canvas.style.height = innerHeight + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cellSize = Math.max(12, Math.min(19, innerWidth / 55));
}

function getLocalPlayer() {
  return players.find(player => player.id === localId);
}

function connect() {
  const name = playerName.value.trim() || "Player";
  const code = roomCode.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "ARENA";
  roomCode.value = code;

  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${location.host}`);
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({ type: "join", name, room: code }));
  });
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.type === "joined") {
      localId = message.id;
      running = true;
      startScreen.hidden = true;
      gameOver.hidden = true;
      pauseScreen.hidden = true;
      hud.hidden = false;
      shareButton.textContent = "INVITE FRIENDS";
      const url = new URL(location.href);
      url.searchParams.set("room", message.room);
      history.replaceState({}, "", url);
    }
    if (message.type === "state") {
      ownerGrid = message.ownerGrid;
      players = message.players;
      updateHud();
    }
    if (message.type === "error") {
      alert(message.message);
      socket.close();
    }
  });
  socket.addEventListener("close", () => {
    if (running) {
      running = false;
      finalScore.textContent = "Connection lost";
      gameOver.hidden = false;
      hud.hidden = true;
    }
  });
}

function updateHud() {
  const scores = players.map(player => ({
    player,
    score: ownerGrid.flat().filter(id => id === player.id).length
  })).sort((a, b) => b.score - a.score);
  const mine = scores.find(item => item.player.id === localId);
  const rank = scores.findIndex(item => item.player.id === localId) + 1;
  scoreEl.textContent = mine ? `${(mine.score / (COLS * ROWS) * 100).toFixed(1)}%` : "0%";
  rankEl.textContent = rank > 0 ? rank : "-";

  const local = getLocalPlayer();
  if (running && local && !local.alive) {
    running = false;
    hud.hidden = true;
    finalScore.textContent = `${scoreEl.textContent} territory`;
    gameOver.hidden = false;
  }
}

function worldCenter() {
  const worldWidth = COLS * cellSize;
  const worldHeight = ROWS * cellSize;
  const local = getLocalPlayer();
  if (!local) {
    camera.x = (innerWidth - worldWidth) / 2;
    camera.y = (innerHeight - worldHeight) / 2;
  } else {
    camera.x = innerWidth / 2 - (local.x + 0.5) * cellSize;
    camera.y = innerHeight / 2 - (local.y + 0.5) * cellSize;
  }
  camera.x = Math.max(innerWidth - worldWidth - 160, Math.min(160, camera.x));
  camera.y = Math.max(innerHeight - worldHeight - 160, Math.min(160, camera.y));
}

function draw() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = "#72cbed";
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  worldCenter();

  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.fillStyle = "#edf8f5";
  ctx.fillRect(0, 0, COLS * cellSize, ROWS * cellSize);

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const id = ownerGrid[y]?.[x];
      if (id === undefined || id < 0) continue;
      const owner = players.find(player => player.id === id);
      if (!owner) continue;
      ctx.fillStyle = owner.color + "55";
      ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
    }
  }

  ctx.strokeStyle = "rgba(93, 144, 162, 0.10)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath();
    ctx.moveTo(x * cellSize, 0);
    ctx.lineTo(x * cellSize, ROWS * cellSize);
    ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * cellSize);
    ctx.lineTo(COLS * cellSize, y * cellSize);
    ctx.stroke();
  }

  for (const player of players) {
    if (!player.alive) continue;
    ctx.fillStyle = player.color;
    ctx.shadowColor = player.color;
    ctx.shadowBlur = 10;
    for (const pos of player.trail || []) {
      ctx.fillRect(pos.x * cellSize + 2, pos.y * cellSize + 2, cellSize - 4, cellSize - 4);
    }
    ctx.shadowBlur = 0;

    const cx = (player.x + 0.5) * cellSize;
    const cy = (player.y + 0.5) * cellSize;
    ctx.fillStyle = player.color;
    ctx.beginPath();
    ctx.arc(cx, cy, cellSize * 0.46, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff";
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.arc(cx - cellSize * 0.12, cy - cellSize * 0.12, cellSize * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.font = `800 ${Math.max(10, cellSize * 0.66)}px Nunito, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#173454";
    ctx.shadowColor = "#fff";
    ctx.shadowBlur = 5;
    ctx.fillText(player.name, cx, cy + cellSize * 0.6);
    ctx.shadowBlur = 0;
  }
  ctx.restore();

  const vignette = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, innerWidth * 0.18, innerWidth / 2, innerHeight / 2, innerWidth * 0.72);
  vignette.addColorStop(0, "rgba(255,255,255,0)");
  vignette.addColorStop(1, "rgba(31,102,145,.18)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  requestAnimationFrame(draw);
}

function setDirection(dx, dy) {
  if (!running || paused || !socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: "direction", dx, dy }));
}

function togglePause(force) {
  if (!running) return;
  paused = typeof force === "boolean" ? force : !paused;
  pauseScreen.hidden = !paused;
  hud.hidden = paused;
}

window.addEventListener("resize", resize);
window.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(key)) event.preventDefault();
  if (key === "arrowup" || key === "w") setDirection(0, -1);
  if (key === "arrowdown" || key === "s") setDirection(0, 1);
  if (key === "arrowleft" || key === "a") setDirection(-1, 0);
  if (key === "arrowright" || key === "d") setDirection(1, 0);
  if (key === "escape" || key === "p") togglePause();
});

document.getElementById("play-button").addEventListener("click", connect);
document.getElementById("again-button").addEventListener("click", () => location.reload());
document.getElementById("pause-button").addEventListener("click", () => togglePause(true));
document.getElementById("resume-button").addEventListener("click", () => togglePause(false));
document.getElementById("restart-button").addEventListener("click", () => location.reload());
document.querySelectorAll("[data-direction]").forEach(button => {
  const press = event => {
    event.preventDefault();
    const [dx, dy] = button.dataset.direction.split(",").map(Number);
    setDirection(dx, dy);
  };
  button.addEventListener("pointerdown", press);
  button.addEventListener("touchstart", press, { passive: false });
});
playerName.addEventListener("keydown", event => {
  if (event.key === "Enter") connect();
});
shareButton.addEventListener("click", async () => {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    shareButton.textContent = "ROOM LINK COPIED";
  } catch {
    prompt("Copy this room link:", url);
  }
});

const queryRoom = new URL(location.href).searchParams.get("room");
if (queryRoom) roomCode.value = queryRoom.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);

let pointerStart = null;
canvas.addEventListener("pointerdown", event => {
  pointerStart = { x: event.clientX, y: event.clientY };
});
canvas.addEventListener("pointerup", event => {
  if (!pointerStart) return;
  const dx = event.clientX - pointerStart.x;
  const dy = event.clientY - pointerStart.y;
  pointerStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
  if (Math.abs(dx) > Math.abs(dy)) setDirection(dx > 0 ? 1 : -1, 0);
  else setDirection(0, dy > 0 ? 1 : -1);
});

resize();
draw();
