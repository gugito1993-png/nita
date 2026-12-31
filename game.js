const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const startScreen = document.getElementById("start-screen");
const hud = document.getElementById("hud");
const pauseScreen = document.getElementById("pause-screen");
const gameOver = document.getElementById("game-over");
const playerName = document.getElementById("player-name");
const scoreEl = document.getElementById("score");
const rankEl = document.getElementById("rank");
const finalScore = document.getElementById("final-score");

const COLS = 48;
const ROWS = 48;
const BOT_COUNT = 7;
const colors = ["#55e1ce", "#ffcc52", "#ff7b75", "#8f82ff", "#4db7ff", "#f58ac7", "#91dd69", "#ff9f43"];

let cellSize = 16;
let grid = [];
let ownerGrid = [];
let player;
let bots = [];
let running = false;
let paused = false;
let lastTime = 0;
let moveAccumulator = 0;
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

function initGame() {
  grid = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  ownerGrid = Array.from({ length: ROWS }, () => Array(COLS).fill(-1));
  bots = [];

  player = makePlayer(0, 8, 8, colors[0], playerName.value.trim() || "Player");
  claimHome(player);

  const spots = [[COLS - 9, 8], [COLS - 9, ROWS - 9], [8, ROWS - 9], [24, 5], [24, ROWS - 6], [5, 24], [COLS - 6, 24]];
  spots.forEach(([x, y], i) => {
    const bot = makePlayer(i + 1, x, y, colors[i + 1], ["Nova", "Pixel", "Mako", "Luna", "Rex", "Zeta", "Kira"][i]);
    claimHome(bot);
    bots.push(bot);
  });

  running = true;
  paused = false;
  lastTime = performance.now();
  moveAccumulator = 0;
  startScreen.hidden = true;
  gameOver.hidden = true;
  pauseScreen.hidden = true;
  hud.hidden = false;
  updateScore();
  requestAnimationFrame(loop);
}

function makePlayer(id, x, y, color, name) {
  return { id, x, y, color, name, dx: 1, dy: 0, nextDx: 1, nextDy: 0, trail: [], alive: true, bot: id !== 0, turnTimer: 0 };
}

function claimHome(p) {
  const left = Math.max(1, p.x - 2);
  const right = Math.min(COLS - 2, p.x + 2);
  const top = Math.max(1, p.y - 2);
  const bottom = Math.min(ROWS - 2, p.y + 2);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      ownerGrid[y][x] = p.id;
    }
  }
  p.dx = p.id === 0 ? 1 : p.x < COLS / 2 ? 1 : -1;
  p.dy = 0;
  p.nextDx = p.dx;
  p.nextDy = p.dy;
}

function isOwned(p, x, y) {
  return ownerGrid[y]?.[x] === p.id;
}

function getPlayers() {
  if (!player) return bots.filter(p => p?.alive);
  return [player, ...bots].filter(p => p?.alive);
}

function movePlayer(p) {
  p.dx = p.nextDx;
  p.dy = p.nextDy;
  const nx = p.x + p.dx;
  const ny = p.y + p.dy;

  if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
    if (p.bot) { chooseBotTurn(p, true); }
    else { p.nextDx = p.dx * -1; p.nextDy = p.dy * -1; p.dx = p.nextDx; p.dy = p.nextDy; }
    return;
  }

  p.x = nx;
  p.y = ny;
  if (!isOwned(p, p.x, p.y)) {
    p.trail.push({ x: p.x, y: p.y, id: p.id });
  } else if (p.trail.length) {
    captureTrail(p);
  }
}

function captureTrail(p) {
  const trailSet = new Set(p.trail.map(v => `${v.x},${v.y}`));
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
    if (trailSet.has(`${x},${y}`) || ownerGrid[y][x] === p.id) continue;
    visited[y][x] = true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < COLS && ny >= 0 && ny < ROWS) stack.push([nx, ny]);
    }
  }

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (trailSet.has(`${x},${y}`) || (!visited[y][x] && ownerGrid[y][x] !== p.id)) {
        ownerGrid[y][x] = p.id;
      }
    }
  }
  p.trail = [];
}

function chooseBotTurn(p, forced = false) {
  p.turnTimer++;
  const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
  const candidates = dirs.filter(([dx, dy]) => {
    if (dx === -p.dx && dy === -p.dy) return false;
    const nx = p.x + dx, ny = p.y + dy;
    return nx >= 1 && nx < COLS - 1 && ny >= 1 && ny < ROWS - 1;
  });
  if (!candidates.length) return;

  let choice;
  if (!forced && p.turnTimer < 6 && Math.random() > 0.3) {
    choice = [p.dx, p.dy];
  } else {
    p.turnTimer = 0;
    choice = candidates[Math.floor(Math.random() * candidates.length)];
  }
  p.nextDx = choice[0];
  p.nextDy = choice[1];
}

function checkCollisions() {
  for (const p of getPlayers()) {
    for (const q of getPlayers()) {
      if (p.id === q.id) continue;
      if (p.x === q.x && p.y === q.y) {
        // Two heads meet: eliminate both only if neither is on its territory.
        if (!isOwned(p, p.x, p.y) || !isOwned(q, q.x, q.y)) {
          p.alive = false;
          q.alive = false;
        }
        continue;
      }
    }
  }

  for (const p of getPlayers()) {
    if (p.trail.length === 0) continue;
    for (const q of getPlayers()) {
      if (p.id === q.id) continue;
      if (p.trail.some(v => v.x === q.x && v.y === q.y)) {
        q.alive = false;
      }
    }
  }

  if (!player.alive) endGame();
}

function updateScore() {
  const scores = getPlayers().map(p => ({
    p,
    score: ownerGrid.flat().filter(id => id === p.id).length
  })).sort((a, b) => b.score - a.score);
  const playerScore = scores.find(v => v.p.id === 0)?.score || 0;
  scoreEl.textContent = (playerScore / (COLS * ROWS) * 100).toFixed(1) + "%";
  rankEl.textContent = scores.findIndex(v => v.p.id === 0) + 1;
}

function loop(time) {
  if (!running) return;
  const dt = Math.min(50, time - lastTime);
  lastTime = time;
  if (!paused) {
    moveAccumulator += dt;
    if (moveAccumulator >= 72) {
      moveAccumulator = 0;
      bots.forEach(p => { if (p.alive) chooseBotTurn(p); });
      getPlayers().forEach(movePlayer);
      checkCollisions();
      updateScore();
    }
  }
  draw();
  requestAnimationFrame(loop);
}

function worldCenter() {
  const worldWidth = COLS * cellSize;
  const worldHeight = ROWS * cellSize;
  if (!player) {
    camera.x = Math.round(innerWidth / 2 - worldWidth / 2);
    camera.y = Math.round(innerHeight / 2 - worldHeight / 2);
    return;
  }
  camera.x = Math.round(innerWidth / 2 - (player.x + 0.5) * cellSize);
  camera.y = Math.round(innerHeight / 2 - (player.y + 0.5) * cellSize);
  camera.x = Math.max(innerWidth - worldWidth - 160, Math.min(160, camera.x));
  camera.y = Math.max(innerHeight - worldHeight - 160, Math.min(160, camera.y));
}

function draw() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = "#111826";
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  worldCenter();

  if (!ownerGrid.length) {
    ctx.fillStyle = "#171f2e";
    ctx.fillRect(camera.x, camera.y, COLS * cellSize, ROWS * cellSize);
    return;
  }

  ctx.save();
  ctx.translate(camera.x, camera.y);

  ctx.fillStyle = "#171f2e";
  ctx.fillRect(0, 0, COLS * cellSize, ROWS * cellSize);

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const id = ownerGrid[y][x];
      if (id >= 0) {
        const p = getPlayers().find(v => v.id === id);
        if (p) {
          ctx.fillStyle = p.color + "55";
          ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
        }
      }
    }
  }

  ctx.strokeStyle = "rgba(181,199,218,.055)";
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

  ctx.strokeStyle = "rgba(255,255,255,.12)";
  ctx.strokeRect(1, 1, COLS * cellSize - 2, ROWS * cellSize - 2);

  for (const p of getPlayers()) {
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 12;
    for (const pos of p.trail) {
      ctx.fillRect(pos.x * cellSize + 2, pos.y * cellSize + 2, cellSize - 4, cellSize - 4);
    }
    ctx.shadowBlur = 0;
  }

  for (const p of getPlayers()) {
    const cx = (p.x + 0.5) * cellSize;
    const cy = (p.y + 0.5) * cellSize;
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(cx, cy, cellSize * 0.43, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,255,255,.72)";
    ctx.beginPath();
    ctx.arc(cx - cellSize * 0.12, cy - cellSize * 0.12, cellSize * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  const vignette = ctx.createRadialGradient(innerWidth/2, innerHeight/2, innerWidth*.2, innerWidth/2, innerHeight/2, innerWidth*.75);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,.32)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
}

function setDirection(dx, dy) {
  if (!running || paused) return;
  if (dx === -player.dx && dy === -player.dy) return;
  player.nextDx = dx;
  player.nextDy = dy;
}

function endGame() {
  running = false;
  hud.hidden = true;
  finalScore.textContent = scoreEl.textContent + " territory";
  gameOver.hidden = false;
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
  if (["arrowup","arrowdown","arrowleft","arrowright","w","a","s","d"," "].includes(key)) event.preventDefault();
  if (key === "arrowup" || key === "w") setDirection(0, -1);
  if (key === "arrowdown" || key === "s") setDirection(0, 1);
  if (key === "arrowleft" || key === "a") setDirection(-1, 0);
  if (key === "arrowright" || key === "d") setDirection(1, 0);
  if (key === "escape" || key === "p") togglePause();
});

document.getElementById("play-button").addEventListener("click", initGame);
document.getElementById("again-button").addEventListener("click", initGame);
document.getElementById("pause-button").addEventListener("click", () => togglePause(true));
document.getElementById("resume-button").addEventListener("click", () => togglePause(false));
document.getElementById("restart-button").addEventListener("click", initGame);
playerName.addEventListener("keydown", event => {
  if (event.key === "Enter") initGame();
});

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
