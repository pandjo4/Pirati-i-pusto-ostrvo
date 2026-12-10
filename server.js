"use strict";
const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const { Server } = require("socket.io");
const { MC, GUESS } = require("./questions");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" }, transports: ["websocket", "polling"], perMessageDeflate: { threshold: 512 }, pingInterval: 20000, pingTimeout: 30000 });
app.use(require("compression")());
app.use(express.static(path.join(__dirname, "public"), {
  maxAge: "7d", etag: true,
  setHeaders: (res, f) => { if (/\.(html|webmanifest)$/.test(f) || /(game|style|questions)\.(js|css)$/.test(f)) res.setHeader("Cache-Control", "no-cache"); }
}));
app.get("/health", (_, res) => res.json({ ok: true, rooms: rooms.size }));

// ======================= KONSTANTE =======================
const COLORS = [
  { name: "Crveni", hex: "#e0463a" },
  { name: "Plavi", hex: "#2f7fd0" },
  { name: "Zeleni", hex: "#2fa36b" }
];
// [naziv, vrsta terena], 18 teritorija koristi mapa 3x6
const TILE_INFO = [
  ["Gusarska luka", "sand"], ["Lubanjin rt", "rock"], ["Palmina uvala", "jungle"], ["Zlatni pijesak", "sand"],
  ["Papagajeva šuma", "jungle"], ["Rum pećina", "rock"], ["Brodolomna obala", "sand"], ["Močvara sirena", "swamp"],
  ["Vulkan Crnobradi", "rock"], ["Kokosov gaj", "jungle"], ["Uvala blaga", "sand"], ["Kosturova stijena", "rock"],
  ["Bijela laguna", "sand"], ["Tajna džungla", "jungle"], ["Topovska litica", "rock"], ["Sidreni zaljev", "sand"],
  ["Kameno groblje", "rock"], ["Rajska plaža", "sand"], ["Mangrove", "swamp"], ["Orlovo gnijezdo", "jungle"]
];
const PICK_MS = 45000;      // vrijeme za biranje polja
const FAST = !!process.env.FAST;
const REVEAL_MS = FAST ? 30 : 4200;     // pauza za prikaz rezultata duela
const ATTACK_CUT_MS = FAST ? 30 : 2400;  // cutscena napada
const WIN_CUT_MS = FAST ? 30 : 4000;     // cutscena pobjede
const CUT_DIR = path.join(__dirname, "public", "cutscenes");
// vraća putanju slike ako postoji (npr. "crveni-plavi"), inače null pa se cutscena preskače
function cutFile(name) {
  const f = name + ".jpeg";
  return fs.existsSync(path.join(CUT_DIR, f)) ? "cutscenes/" + f : null;
}
const slug = p => p.colorName.toLowerCase();
const BASE_VALUE = 1000, EXPAND_VALUE = 200, CAPTURE_VALUE = 400, DEFENSE_BONUS = 100;
const rooms = new Map();
const EMOTES = ["Ha ha!", "Grrr!", "Bravo!", "Jao!", "Čuvaj se!", "Dobra igra"];

// ======================= POMOĆNE FUNKCIJE =======================
const rnd = n => Math.floor(Math.random() * n);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function newCode() {
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ"; let c;
  do { c = Array.from({ length: 4 }, () => L[rnd(L.length)]).join(""); } while (rooms.has(c));
  return c;
}
function newToken() { return require("crypto").randomBytes(12).toString("hex"); }
function cleanName(n) { return String(n || "").replace(/[<>]/g, "").trim().slice(0, 16) || "Pirat"; }
function setTimer(room, ms, fn) {
  clearTimeout(room.timer);
  room.timer = setTimeout(() => { room.timer = null; try { fn(); } catch (e) { console.error(e); } }, ms);
}
function log(room, msg) { room.log.push(msg); if (room.log.length > 40) room.log.shift(); room.message = msg; }
const coord = (room, id) => String.fromCharCode(65 + (id % room.map.cols)) + (Math.floor(id / room.map.cols) + 1);

// ======================= SOBE =======================
function createRoom(socket, data) {
  const code = newCode();
  const room = {
    code, host: null, phase: "lobby", settings: { seconds: [15, 20, 30].includes(+data.seconds) ? +data.seconds : 20, rounds: +data.rounds === 6 ? 6 : 4 },
    players: [], tiles: [], adj: [], map: null, order: [], step: 0, turn: -1, round: 0, queue: [], qpos: 0,
    challenge: null, attack: null, cutscene: null, pickDeadline: 0, message: "Čekamo posadu...", log: [], winner: null, timer: null,
    bags: { mc: [], guess: [] }, updated: Date.now()
  };
  rooms.set(code, room);
  addPlayer(room, socket, data.name);
  room.host = room.players[0].token;
  return room;
}
function addPlayer(room, socket, name) {
  const idx = room.players.length;
  const p = { token: newToken(), idx, name: cleanName(name), color: COLORS[idx].hex, colorName: COLORS[idx].name, score: 0, alive: true, connected: true, sid: socket.id, wings: true };
  room.players.push(p);
  attach(socket, room, p);
  log(room, `${p.name} se ukrcao na brod.`);
  return p;
}
function attach(socket, room, p) {
  p.sid = socket.id; p.connected = true;
  socket.data.code = room.code; socket.data.token = p.token;
  socket.join(room.code);
  socket.emit("joined", { code: room.code, token: p.token, idx: p.idx });
}
function playerOf(socket) {
  const room = rooms.get(socket.data.code); if (!room) return {};
  const p = room.players.find(x => x.token === socket.data.token);
  return { room, p };
}

// izbacuje igrača iz lobbyja, prebacuje domaćina i briše praznu sobu
function removeFromLobby(room, p) {
  room.players = room.players.filter(x => x !== p);
  room.players.forEach((x, i) => { x.idx = i; x.color = COLORS[i].hex; x.colorName = COLORS[i].name; });
  if (!room.players.length) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  if (room.host === p.token) room.host = room.players[0].token;
  log(room, `${p.name} je napustio brod.`);
  room.players.forEach(x => x.connected && io.to(x.sid).emit("joined", { code: room.code, token: x.token, idx: x.idx }));
  broadcast(room);
}

// ======================= MAPA =======================
function buildMap(room) {
  const n = room.players.length;
  const spec = { cols: 3, rows: 6 };   // 18 polja za 2 ili 3 igraca
  room.map = { ...spec, seed: 1 + rnd(1e9) };
  const total = spec.cols * spec.rows;
  room.tiles = Array.from({ length: total }, (_, id) => ({
    id, name: TILE_INFO[id][0], kind: TILE_INFO[id][1], owner: null, value: 0, base: false, towers: 0, ruin: false
  }));
  room.adj = room.tiles.map(t => {
    const c = t.id % spec.cols, r = Math.floor(t.id / spec.cols), out = [];
    if (r > 0) out.push(t.id - spec.cols);
    if (r < spec.rows - 1) out.push(t.id + spec.cols);
    if (c > 0) out.push(t.id - 1);
    if (c < spec.cols - 1) out.push(t.id + 1);
    return out;
  });
}
const ownedBy = (room, idx) => room.tiles.filter(t => t.owner === idx);
const touchesOwn = (room, tileId, idx) => room.adj[tileId].some(n => room.tiles[n].owner === idx);

// ======================= START I FAZE =======================
function startGame(room) {
  room.players.forEach(p => { p.score = 0; p.alive = true; p.wings = true; });
  buildMap(room);
  room.order = shuffle(room.players.map(p => p.idx));
  room.phase = "base"; room.step = 0; room.round = 0; room.winner = null; room.challenge = null; room.attack = null; room.cutscene = null;
  log(room, "Brodovi su stigli do ostrva! Svaki kapetan postavlja svoju tvrđavu (1000 bodova).");
  beginPick(room, room.order[0]);
}

function beginPick(room, idx) {
  room.turn = idx; room.challenge = null;
  room.pickDeadline = Date.now() + PICK_MS;
  const p = room.players[idx];
  setTimer(room, p.connected ? PICK_MS : 1500, () => autoPick(room));
  broadcast(room);
}
function autoPick(room) {
  if (!["base", "expand", "attack"].includes(room.phase)) return;
  const idx = room.turn, opts = optionsFor(room, idx);
  if (!opts.length) return advanceAfterPick(room);
  const pick = opts[rnd(opts.length)];
  log(room, `${room.players[idx].name} nije stigao birati, izabrano je automatski.`);
  applyPick(room, idx, pick, false);
}

// polja koja trenutni igrač smije izabrati (osnovna pravila)
function optionsFor(room, idx) {
  const free = room.tiles.filter(t => t.owner === null);
  if (room.phase === "base") {
    const bases = room.tiles.filter(t => t.base);
    return free.filter(t => !bases.some(b => room.adj[t.id].includes(b.id))).map(t => t.id);
  }
  if (room.phase === "expand") {
    const adjacent = free.filter(t => touchesOwn(room, t.id, idx));
    return (adjacent.length ? adjacent : free).map(t => t.id);   // ako nema susjednih - bilo koje slobodno
  }
  if (room.phase === "attack") return attackOptions(room, idx, false);
  return [];
}
const lastRound = room => room.round === room.settings.rounds;
const wingsAllowed = (room, idx) => room.phase === "attack" && room.players[idx].wings && room.round >= 2 && !lastRound(room);
function enemyTiles(room, idx) { return room.tiles.filter(t => t.owner !== null && t.owner !== idx && room.players[t.owner].alive); }
function attackOptions(room, idx, wings) {
  const enemy = enemyTiles(room, idx);
  if (wings) return wingsAllowed(room, idx) ? enemy.map(t => t.id) : [];
  if (lastRound(room)) return enemy.map(t => t.id);
  const pool = room.round === 1 ? enemy.filter(t => !t.base) : enemy;
  const adjacent = pool.filter(t => touchesOwn(room, t.id, idx));
  return (adjacent.length ? adjacent : pool.length ? pool : enemy).map(t => t.id);
}

function applyPick(room, idx, tileId, wings) {
  const p = room.players[idx], t = room.tiles[tileId];
  if (room.phase === "base") {
    t.owner = idx; t.base = true; t.towers = 3; t.value = BASE_VALUE; p.score += BASE_VALUE;
    log(room, `${p.name} postavlja tvrđavu na polje ${coord(room, tileId)} (${t.name}).`);
    room.step++;
    if (room.step < room.order.length) return beginPick(room, room.order[room.step]);
    room.phase = "expand"; room.step = 0;
    log(room, "Širenje teritorije! Svaki kapetan uzima susjedno polje (+200). Pitanja još nema.");
    return beginPick(room, expandPlayer(room));
  }
  if (room.phase === "expand") {
    t.owner = idx; t.value = EXPAND_VALUE; p.score += EXPAND_VALUE;
    log(room, `${p.name} uzima ${coord(room, tileId)} (${t.name}) (+200).`);
    room.step++;
    if (room.tiles.some(x => x.owner === null)) return beginPick(room, expandPlayer(room));
    return startBattle(room);
  }
  if (room.phase === "attack") {
    if (wings) { p.wings = false; log(room, `${p.name} ispaljuje TOP DOMETA!`); }
    return startAttack(room, idx, tileId);
  }
}
function advanceAfterPick(room) {
  if (room.phase === "attack") return nextAttacker(room);
}
function expandPlayer(room) {   // zmijski redoslijed: 1-2-3-3-2-1-1-2-3...
  const n = room.order.length, k = room.step % (2 * n);
  return room.order[k < n ? k : 2 * n - 1 - k];
}

// ======================= BORBA =======================
function startBattle(room) {
  room.phase = "attack"; room.round = 0;
  log(room, "Sva polja su zauzeta. POČINJE BORBA! Sada kreću pitanja.");
  nextRound(room);
}
function nextRound(room) {
  const alive = room.players.filter(p => p.alive).map(p => p.idx);
  if (alive.length <= 1) return finish(room);
  room.round++;
  if (room.round > room.settings.rounds) return finish(room);
  if (lastRound(room)) {
    room.queue = alive.sort((a, b) => room.players[b].score - room.players[a].score);
  } else {
    const base = room.order.filter(i => alive.includes(i)), k = (room.round - 1) % base.length;
    room.queue = base.slice(k).concat(base.slice(0, k));
  }
  room.qpos = 0;
  const txt = room.round === 1 ? "samo susjedne teritorije, tvrđave su sigurne"
    : lastRound(room) ? "ZADNJI KRUG: napadaš bilo koju teritoriju!"
    : "susjedne teritorije i tvrđave";
  log(room, `Krug ${room.round}/${room.settings.rounds}: ${txt}${txt.endsWith("!") ? "" : "."}`);
  nextAttacker(room);
}
function nextAttacker(room) {
  while (room.qpos < room.queue.length && !room.players[room.queue[room.qpos]].alive) room.qpos++;
  if (room.players.filter(p => p.alive).length <= 1) return finish(room);
  if (room.qpos >= room.queue.length) return nextRound(room);
  const idx = room.queue[room.qpos++];
  if (!attackOptions(room, idx, false).length) return nextAttacker(room);
  beginPick(room, idx);
}

function startAttack(room, att, tileId) {
  const t = room.tiles[tileId];
  room.attack = { att, def: t.owner, tile: tileId, towersTotal: t.base ? 3 : 1 };
  const A = room.players[att], D = room.players[t.owner];
  log(room, `${A.name} napada ${coord(room, tileId)} (${t.name}), branilac ${D.name}${t.base ? ". TVRĐAVA!" : "."}`);
  const file = cutFile(slug(A) + "-" + slug(D));   // null = klijent crta generisanu cutscenu
  room.turn = -1; room.challenge = null;
  room.cutscene = { type: "attack", file, att: att, def: t.owner, tile: tileId };
  broadcast(room);
  setTimer(room, ATTACK_CUT_MS, () => { room.cutscene = null; askMC(room); });
}
function draw(room, kind) {
  const bag = room.bags[kind], src = kind === "mc" ? MC : GUESS;
  if (!bag.length) room.bags[kind] = shuffle(src.map((_, i) => i));
  return src[room.bags[kind].pop()];
}
function askMC(room, participants, kind) {
  const a = room.attack, item = draw(room, "mc");
  const opts = shuffle(item.slice(1));
  room.challenge = {
    kind: "duel", phase: "mc", att: a.att, def: a.def, tile: a.tile, base: room.tiles[a.tile].base,
    tower: room.tiles[a.tile].base ? room.tiles[a.tile].towers : 0,
    participants: [a.att, a.def], q: { t: item[0], o: opts }, correct: opts.indexOf(item[1]),
    deadline: Date.now() + room.settings.seconds * 1000, answers: {}, reveal: null
  };
  room.turn = -1;
  setTimer(room, room.settings.seconds * 1000 + 700, () => resolveMC(room));
  broadcast(room);
}
function askGuess(room, participants, kind) {
  const item = draw(room, "guess");
  const prev = room.challenge || {};
  room.challenge = {
    kind, phase: "guess", att: prev.att, def: prev.def, tile: prev.tile, base: prev.base, tower: prev.tower,
    participants, q: { t: item[0] }, truth: item[1], note: item[2],
    deadline: Date.now() + (room.settings.seconds + 10) * 1000, answers: {}, reveal: null
  };
  room.turn = -1;
  setTimer(room, (room.settings.seconds + 10) * 1000 + 700, () => resolveGuess(room));
  broadcast(room);
}
function connectedAllAnswered(room) {
  const c = room.challenge;
  return c.participants.every(i => c.answers[i] !== undefined || !room.players[i].connected);
}
function onAnswer(room, idx, v) {
  const c = room.challenge;
  if (!c || (c.phase !== "mc" && c.phase !== "guess")) return;
  if (!c.participants.includes(idx) || c.answers[idx] !== undefined) return;
  if (Date.now() > c.deadline + 600) return;
  if (c.phase === "mc") { v = Math.floor(Number(v)); if (!(v >= 0 && v < 4)) return; }
  else { v = Number(v); if (!Number.isFinite(v) || Math.abs(v) > 1e12) return; }
  c.answers[idx] = { v, t: Date.now() };
  broadcast(room);
  if (connectedAllAnswered(room)) (c.phase === "mc" ? resolveMC : resolveGuess)(room);
}

function resolveMC(room) {
  const c = room.challenge; if (!c || c.phase !== "mc") return;
  clearTimeout(room.timer);
  const ok = i => c.answers[i] !== undefined && c.answers[i].v === c.correct;
  const aOK = ok(c.att), dOK = ok(c.def);
  const revealBase = { correct: c.correct, answers: Object.fromEntries(Object.entries(c.answers).map(([i, x]) => [i, x.v])) };
  if (aOK && dOK) {
    c.phase = "reveal"; c.reveal = { ...revealBase, text: "Oboje tačno! Odlučuje pitanje procjene..." };
    broadcast(room);
    return setTimer(room, FAST ? 30 : 2600, () => askGuess(room, [c.att, c.def], "duel"));
  }
  const attackerWon = aOK && !dOK, bonus = dOK && !aOK;
  const text = attackerWon ? "Napadač pogađa, branilac promašuje!" : dOK ? "Branilac pogađa i brani teritoriju! (+100)" : "Napadač je promašio, odbrana uspješna.";
  finishDuel(room, c, attackerWon, bonus, { ...revealBase, text });
}
function closest(room, c) {
  const list = c.participants.filter(i => c.answers[i] !== undefined)
    .map(i => ({ i, d: Math.abs(c.answers[i].v - c.truth), t: c.answers[i].t }))
    .sort((x, y) => x.d - y.d || x.t - y.t);
  return list.length ? list[0].i : null;
}
function resolveGuess(room) {
  const c = room.challenge; if (!c || c.phase !== "guess") return;
  clearTimeout(room.timer);
  const reveal = { truth: c.truth, note: c.note, answers: Object.fromEntries(Object.entries(c.answers).map(([i, x]) => [i, x.v])) };
  let winner = closest(room, c);
  if (c.kind === "tiebreak") {
    if (winner === null) winner = c.participants[rnd(c.participants.length)];
    c.phase = "reveal"; c.reveal = { ...reveal, text: `${room.players[winner].name} je najbliži i osvaja pobjedu!` };
    broadcast(room);
    return setTimer(room, REVEAL_MS + 1000, () => { room.winner = winner; endGame(room); });
  }
  if (winner === null) winner = c.def;
  finishDuel(room, c, winner === c.att, false, { ...reveal, text: winner === c.att ? "Napadač je bliži tačnom odgovoru!" : "Branilac je bliži tačnom odgovoru!" });
}
function finishDuel(room, c, attackerWon, bonus, reveal) {
  c.phase = "reveal"; c.reveal = { ...reveal, attackerWon, bonus };
  broadcast(room);
  setTimer(room, REVEAL_MS, () => applyDuel(room, attackerWon, bonus));
}

function applyDuel(room, attackerWon, bonus) {
  const a = room.attack, t = room.tiles[a.tile], A = room.players[a.att], D = room.players[a.def];
  room.challenge = null;
  if (!attackerWon) {
    if (bonus) { D.score += DEFENSE_BONUS; log(room, `${D.name} uspješno brani ${coord(room, t.id)} (+100).`); }
    else log(room, `${D.name} odbija napad na ${coord(room, t.id)}.`);
    return nextAttacker(room);
  }
  if (t.base) {
    t.towers--;
    if (t.towers > 0) {
      log(room, `Kula pada! Tvrđava ${D.name} ima još ${t.towers} ${t.towers === 1 ? "kulu" : "kule"}. Napad se nastavlja!`);
      return askMC(room);
    }
    // tvrđava pala, napadač preuzima sve
    const gained = D.score;
    room.tiles.forEach(x => { if (x.owner === D.idx) x.owner = A.idx; });
    t.base = false; t.ruin = true; t.value = BASE_VALUE; t.towers = 0;
    A.score += gained; D.score = 0; D.alive = false;
    log(room, `TVRĐAVA PALA! ${A.name} preuzima sve teritorije i ${gained} bodova od ${D.name}. ${D.name} je eliminisan!`);
    return nextAttacker(room);
  }
  const loss = t.value, gain = t.ruin ? 1000 : CAPTURE_VALUE;
  D.score -= loss; A.score += gain; t.owner = A.idx; t.value = CAPTURE_VALUE; t.ruin = false;
  log(room, `${A.name} osvaja ${coord(room, t.id)} (${t.name})! (+${gain} / ${D.name} -${loss})`);
  nextAttacker(room);
}

// ======================= KRAJ =======================
function finish(room) {
  clearTimeout(room.timer);
  const alive = room.players.filter(p => p.alive);
  const top = Math.max(...alive.map(p => p.score));
  const tied = alive.filter(p => p.score === top).map(p => p.idx);
  if (tied.length > 1) {
    log(room, "Izjednačeno! Odlučuje pitanje procjene među vodećima.");
    room.attack = null; room.phase = "attack";
    room.challenge = { att: null, def: null, tile: null };
    return askGuess(room, tied, "tiebreak");
  }
  room.winner = tied[0]; endGame(room);
}
function endGame(room) {
  clearTimeout(room.timer);
  room.challenge = null; room.turn = -1;
  const W = room.players[room.winner];
  log(room, `${W.name} je pobjednik i vlasnik blaga!`);
  const file = cutFile("pobjeda-" + slug(W));
  // prvo cutscena pobjede, tek onda ekran s rezultatima
  room.cutscene = { type: "win", file, winner: room.winner };
  broadcast(room);
  setTimer(room, WIN_CUT_MS, () => { room.cutscene = null; room.phase = "over"; broadcast(room); });
}

// ======================= STANJE ZA KLIJENTE =======================
function view(room, idx) {
  const c = room.challenge;
  const me = room.players[idx];
  let options = [], wingsOptions = [];
  if (room.turn === idx && ["base", "expand", "attack"].includes(room.phase) && !c) {
    options = optionsFor(room, idx);
    if (wingsAllowed(room, idx)) wingsOptions = attackOptions(room, idx, true);
  }
  return {
    now: Date.now(), code: room.code, phase: room.phase, settings: room.settings, you: idx,
    isHost: me.token === room.host, map: room.map,
    players: room.players.map(p => ({ idx: p.idx, name: p.name, color: p.color, colorName: p.colorName, score: p.score, alive: p.alive, connected: p.connected, wings: p.wings })),
    tiles: room.tiles.map(t => ({ id: t.id, name: t.name, kind: t.kind, owner: t.owner, value: t.value, base: t.base, towers: t.towers, ruin: t.ruin })),
    cutscene: room.cutscene, turn: room.turn, round: room.round, pickDeadline: room.turn >= 0 ? room.pickDeadline : 0,
    options, wingsOptions, wingsAllowed: wingsAllowed(room, idx) && room.turn === idx,
    lastRound: room.phase === "attack" && lastRound(room),
    challenge: c && c.phase ? {
      kind: c.kind, phase: c.phase, att: c.att, def: c.def, tile: c.tile, base: c.base, tower: c.tower, participants: c.participants,
      q: c.q, deadline: c.deadline, answered: Object.keys(c.answers).map(Number),
      myAnswer: c.answers[idx] ? c.answers[idx].v : null, reveal: c.reveal
    } : null,
    message: room.message, log: room.log.slice(-12), winner: room.winner
  };
}
function broadcast(room) {
  room.updated = Date.now();
  room.players.forEach(p => { if (p.connected && p.sid) io.to(p.sid).emit("state", view(room, p.idx)); });
}

// ======================= SOCKET DOGAĐAJI =======================
io.on("connection", socket => {
  const err = m => socket.emit("notice", m);

  socket.on("create", d => {
    const room = createRoom(socket, d || {});
    broadcast(room);
  });
  socket.on("join", d => {
    const room = rooms.get(String(d && d.code || "").trim().toUpperCase());
    if (!room) return err("Soba s tim kodom ne postoji.");
    if (room.phase !== "lobby") return err("Partija je već počela.");
    if (room.players.length >= 3) return err("Brod je pun (najviše 3 kapetana).");
    addPlayer(room, socket, d.name);
    broadcast(room);
  });
  socket.on("rejoin", d => {
    const room = rooms.get(String(d && d.code || "").toUpperCase());
    const p = room && room.players.find(x => x.token === d.token);
    if (!p) return socket.emit("rejoinFailed");
    attach(socket, room, p);
    log(room, `${p.name} se vratio na brod.`);
    broadcast(room);
    if (room.turn === p.idx && room.phase !== "over") {   // vrati puno vrijeme za potez ako je bio odsutan
      room.pickDeadline = Math.max(room.pickDeadline, Date.now() + 15000);
      setTimer(room, room.pickDeadline - Date.now(), () => autoPick(room));
    }
  });
  socket.on("settings", d => {
    const { room, p } = playerOf(socket);
    if (!room || room.phase !== "lobby" || p.token !== room.host) return;
    if ([15, 20, 30].includes(+d.seconds)) room.settings.seconds = +d.seconds;
    if ([4, 6].includes(+d.rounds)) room.settings.rounds = +d.rounds;
    broadcast(room);
  });
  socket.on("start", () => {
    const { room, p } = playerOf(socket);
    if (!room || room.phase !== "lobby" || p.token !== room.host) return;
    if (room.players.length < 2) return err("Potrebna su najmanje 2 kapetana.");
    startGame(room);
  });
  socket.on("pick", d => {
    const { room, p } = playerOf(socket);
    if (!room || !["base", "expand"].includes(room.phase) || room.turn !== p.idx) return;
    const tile = Number(d && d.tile);
    if (!optionsFor(room, p.idx).includes(tile)) return err("To polje ne možeš izabrati.");
    clearTimeout(room.timer);
    applyPick(room, p.idx, tile, false);
  });
  socket.on("attack", d => {
    const { room, p } = playerOf(socket);
    if (!room || room.phase !== "attack" || room.turn !== p.idx || room.challenge) return;
    const tile = Number(d && d.tile), wings = !!(d && d.wings);
    if (!attackOptions(room, p.idx, wings).includes(tile)) return err("Tu metu ne možeš napasti.");
    clearTimeout(room.timer);
    room.turn = -1;
    applyPick(room, p.idx, tile, wings);
  });
  socket.on("answer", v => {
    const { room, p } = playerOf(socket); if (room && p) onAnswer(room, p.idx, v);
  });
  socket.on("emote", e => {
    const { room, p } = playerOf(socket); if (!room || !p) return;
    if (!EMOTES.includes(e)) return;
    io.to(room.code).emit("emote", { from: p.idx, e });
  });
  socket.on("again", () => {
    const { room, p } = playerOf(socket);
    if (!room || room.phase !== "over" || p.token !== room.host) return;
    room.phase = "lobby"; room.challenge = null; room.cutscene = null; room.winner = null; room.turn = -1; room.log = [];
    room.players = room.players.filter(x => x.connected).map((x, i) => Object.assign(x, { idx: i, color: COLORS[i].hex, colorName: COLORS[i].name, score: 0, alive: true, wings: true }));
    log(room, "Nova partija! Čekamo posadu...");
    room.players.forEach(x => io.to(x.sid).emit("joined", { code: room.code, token: x.token, idx: x.idx }));
    broadcast(room);
  });
  socket.on("leave", () => {
    const { room, p } = playerOf(socket);
    if (!room || !p || room.phase !== "lobby") return;
    p.connected = false;
    socket.leave(room.code);
    socket.data.code = null; socket.data.token = null;
    removeFromLobby(room, p);
    socket.emit("left");
  });
  socket.on("disconnect", () => {
    const { room, p } = playerOf(socket); if (!room || !p || p.sid !== socket.id) return;
    p.connected = false;
    if (room.phase === "lobby") {
      removeFromLobby(room, p);
    } else if (room.challenge && ["mc", "guess"].includes(room.challenge.phase) && connectedAllAnswered(room)) {
      (room.challenge.phase === "mc" ? resolveMC : resolveGuess)(room);
    } else if (room.turn === p.idx && ["base", "expand", "attack"].includes(room.phase)) {
      setTimer(room, 1500, () => autoPick(room));
    }
    broadcast(room);
  });
});

setInterval(() => {   // čišćenje starih soba
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.updated > 3 * 3600 * 1000) { clearTimeout(r.timer); rooms.delete(code); }
}, 10 * 60 * 1000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Pirati i pusto ostrvo na portu " + PORT));
