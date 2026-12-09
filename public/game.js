"use strict";
const socket = io();
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LS = "pirati-triviador";
let S = null, offset = 0, selected = null, wingsMode = false, mapKey = "", duelKey = "", prevSig = "";
let soundOn = true, actx = null, cutKey = "", winPlayed = false;

// ---------- zvuk ----------
function beep(f, d = .12, type = "sine", v = .05, when = 0) {
  if (!soundOn) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + when;
    o.type = type; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.start(t); o.stop(t + d);
  } catch (e) { }
}
const sfx = {
  pick: () => beep(520, .08, "triangle"), start: () => { beep(330, .15, "square", .03); beep(440, .15, "square", .03, .15); },
  good: () => { beep(520, .12); beep(780, .18, "sine", .05, .12); }, bad: () => beep(150, .3, "sawtooth", .04),
  hit: () => { beep(110, .22, "sawtooth", .06); beep(220, .18, "square", .03, .12); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => beep(f, .25, "triangle", .06, i * .15))
};
$("btnSound").onclick = () => { soundOn = !soundOn; $("btnSound").textContent = soundOn ? "Zvuk: da" : "Zvuk: ne"; if (soundOn) sfx.pick(); };

// ---------- veza ----------
const saved = () => { try { return JSON.parse(localStorage.getItem(LS)); } catch (e) { return null; } };
socket.on("connect", () => { const s = saved(); if (s) socket.emit("rejoin", s); });
socket.on("joined", d => { localStorage.setItem(LS, JSON.stringify({ code: d.code, token: d.token })); history.replaceState(null, "", "?room=" + d.code); });
socket.on("rejoinFailed", () => { localStorage.removeItem(LS); S = null; show("screenHome"); });
socket.on("left", () => {
  localStorage.removeItem(LS); S = null; selected = null; wingsMode = false;
  history.replaceState(null, "", location.pathname);
  ["duel", "over", "cut"].forEach(i => $(i).classList.add("hidden"));
  show("screenHome");
});
socket.on("notice", toast);
socket.on("state", s => { offset = s.now - Date.now(); const old = S; S = s; onState(old); });
socket.on("emote", ({ from, e }) => {
  const el = document.querySelector(`.pc[data-i="${from}"]`); if (!el) return;
  const f = document.createElement("div"); f.className = "float"; f.textContent = e; f.style.setProperty("--c", S && S.players[from] ? S.players[from].color : "#333"); el.appendChild(f); setTimeout(() => f.remove(), 1900);
});
function toast(m) { const t = $("toast"); t.textContent = m; t.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add("hidden"), 2600); }
const nowS = () => Date.now() + offset;

// ---------- početna ----------
const qs = new URLSearchParams(location.search);
if (qs.get("room")) $("code").value = qs.get("room").toUpperCase().slice(0, 4);
$("name").value = localStorage.getItem("pirati-name") || "";
const nm = () => { const n = $("name").value.trim(); localStorage.setItem("pirati-name", n); return n; };
$("btnCreate").onclick = () => socket.emit("create", { name: nm(), seconds: 20, rounds: 4 });
$("btnJoin").onclick = () => socket.emit("join", { name: nm(), code: $("code").value });
["btnRules", "btnRules2", "btnRules3"].forEach(i => $(i).onclick = () => $("rules").classList.remove("hidden"));
$("btnCloseRules").onclick = () => $("rules").classList.add("hidden");
$("btnCopy").onclick = () => {
  const url = location.origin + "/?room=" + S.code;
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast("Link kopiran!"), () => prompt("Kopiraj link:", url));
};
$("btnStart").onclick = () => socket.emit("start");
$("btnLeave").onclick = () => socket.emit("leave");
const EMOTES = ["Ha ha!", "Grrr!", "Bravo!", "Jao!", "Čuvaj se!", "Dobra igra"];
$("emotes").innerHTML = EMOTES.map(e => `<button data-e="${e}">${e}</button>`).join("");
$("emotes").onclick = e => { const b = e.target.closest("button"); if (b) socket.emit("emote", b.dataset.e); };

function show(id) { ["screenHome", "screenLobby", "screenGame"].forEach(x => $(x).classList.toggle("hidden", x !== id)); }

// ---------- glavni render ----------
function onState(old) {
  if (!old || old.turn !== S.turn || old.phase !== S.phase || old.round !== S.round) { selected = null; wingsMode = false; }
  if (S.phase === "lobby") { show("screenLobby"); renderLobby(); ["duel", "over", "cut"].forEach(i => $(i).classList.add("hidden")); cutKey = ""; winPlayed = false; return; }
  show("screenGame");
  renderTop(); renderPlayers(); renderMap(); renderAction(); renderDuel(); renderLog(); renderOver(); renderCut();
  // zvukovi
  const sig = (S.challenge ? S.challenge.phase + (S.challenge.reveal ? "r" : "") : "-") + "|" + S.phase;
  if (sig !== prevSig) {
    if (S.challenge && S.challenge.phase === "mc") sfx.start();
    if (S.challenge && S.challenge.reveal) (S.challenge.reveal.attackerWon === false || S.challenge.reveal.attackerWon === undefined ? sfx.good : sfx.bad)();
    if (S.phase === "over" && !winPlayed) { sfx.win(); winPlayed = true; }
    prevSig = sig;
  } else if (old && old.turn !== S.turn && S.turn === S.you) { sfx.pick(); if (navigator.vibrate) navigator.vibrate(120); }
}

function renderLobby() {
  $("lobbyCode").textContent = S.code;
  $("lobbyPlayers").innerHTML = S.players.map((p, i) => `<div class="lp" style="--c:${p.color}"><span class="dot"></span>${esc(p.name)}${p.idx === S.you ? " (ti)" : ""}${i === 0 ? '<span class="crown">domaćin</span>' : ""}</div>`).join("");
  const st = S.settings;
  $("lobbySettings").innerHTML = S.isHost ? `
    <label>Vrijeme za odgovor</label>
    <select id="selSec">${[15, 20, 30].map(v => `<option value="${v}" ${v === st.seconds ? "selected" : ""}>${v} sekundi</option>`).join("")}</select>
    <label>Dužina bitke</label>
    <select id="selRounds"><option value="4" ${st.rounds === 4 ? "selected" : ""}>Kratka: 4 kruga</option><option value="6" ${st.rounds === 6 ? "selected" : ""}>Duga: 6 krugova</option></select>`
    : `<div class="small">Vrijeme za odgovor: ${st.seconds}s • Bitka: ${st.rounds} kruga</div>`;
  if (S.isHost) { const f = () => socket.emit("settings", { seconds: $("selSec").value, rounds: $("selRounds").value }); $("selSec").onchange = f; $("selRounds").onchange = f; }
  $("btnStart").classList.toggle("hidden", !S.isHost);
  $("btnStart").disabled = S.players.length < 2;
  $("lobbyHint").textContent = S.isHost ? (S.players.length < 2 ? "Čekamo još barem jednog kapetana..." : `Posada: ${S.players.length}/3`) : "Čekamo da domaćin pokrene igru...";
}

function renderTop() {
  $("roomTag").textContent = "Soba " + S.code;
  const ph = { base: "Postavljanje tvrđava", expand: "Širenje teritorije", attack: S.round ? `Bitka • krug ${S.round}/${S.settings.rounds}` : "Bitka", over: "Kraj igre" }[S.phase];
  $("phaseTag").textContent = ph + (S.lastRound ? " | zadnji krug" : "");
  $("banner").textContent = S.message || "";
}
function renderPlayers() {
  const act = S.challenge ? [S.challenge.att] : [S.turn];
  $("players").innerHTML = S.players.map(p => {
    const bases = S.tiles.filter(t => t.owner === p.idx && t.base).reduce((a, t) => a + t.towers, 0);
    const cnt = S.tiles.filter(t => t.owner === p.idx).length;
    return `<div class="pc ${act.includes(p.idx) ? "active" : ""} ${p.alive ? "" : "dead"} ${p.idx === S.you ? "me" : ""}" data-i="${p.idx}" style="--c:${p.color}">
      <div class="n">${esc(p.name)}</div><div class="s">${p.score}</div>
      <div class="m">${p.alive ? `<span title="Polja">${cnt} polja</span><span title="Kule">${bases} kula</span>` : "<span>ispao</span>"}${p.alive && p.wings && S.phase === "attack" ? '<span class="topTag" title="Top dometa">top</span>' : ""}${p.connected ? "" : '<span class="off">offline</span>'}</div></div>`;
  }).join("");
}

// ---------- mapa ----------
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const KIND = { sand: ["#efdca2", "#e0c985"], jungle: ["#86b86c", "#6fa457"], rock: ["#b1a89c", "#9b9185"], swamp: ["#93a97a", "#7f9768"] };
function drawDecor(g, kind) {
  if (kind === "sand") { mk("path", { d: "M0 4q6-7 12 0t12 0", fill: "none", stroke: "#b99a4a", "stroke-width": 2.5, "stroke-linecap": "round" }, g); mk("circle", { cx: 6, cy: 11, r: 1.8, fill: "#b99a4a" }, g); mk("circle", { cx: 17, cy: 10, r: 1.8, fill: "#b99a4a" }, g); }
  else if (kind === "jungle") { mk("rect", { x: 7, y: 2, width: 3, height: 9, fill: "#6b4a22" }, g); mk("circle", { cx: 8.5, cy: -1, r: 7, fill: "#3f7a3a" }, g); mk("rect", { x: 18, y: 5, width: 2.5, height: 7, fill: "#6b4a22" }, g); mk("circle", { cx: 19, cy: 3, r: 5, fill: "#4e8d46" }, g); }
  else if (kind === "rock") { mk("path", { d: "M0 11L7 0L14 11Z", fill: "#7d7367" }, g); mk("path", { d: "M10 11L17 3L25 11Z", fill: "#968c7f" }, g); }
  else { mk("path", { d: "M4 11V0M12 11V-4M20 11V1", stroke: "#5b7a4a", "stroke-width": 2.5, "stroke-linecap": "round", fill: "none" }, g); mk("ellipse", { cx: 12, cy: -5, rx: 2.5, ry: 4, fill: "#6d4a2a" }, g); }
}
const SVGNS = "http://www.w3.org/2000/svg";
const mk = (tag, attrs = {}, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
function coordOf(id) { return String.fromCharCode(65 + id % S.map.cols) + (Math.floor(id / S.map.cols) + 1); }
function neighborsOf(id) {
  const { cols, rows } = S.map, c = id % cols, r = Math.floor(id / cols), o = [];
  if (r > 0) o.push(id - cols); if (r < rows - 1) o.push(id + cols); if (c > 0) o.push(id - 1); if (c < cols - 1) o.push(id + 1); return o;
}
function buildMap() {
  const { cols, rows, seed } = S.map, R = mulberry(seed), U = 100, svg = $("map");
  svg.innerHTML = "";
  const W = cols * U + 160, H = rows * U + 160;
  svg.setAttribute("viewBox", `-80 -80 ${W} ${H}`);
  const defs = mk("defs", {}, svg);
  const g1 = mk("linearGradient", { id: "sea", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  mk("stop", { offset: "0", "stop-color": "#1d7aa0" }, g1); mk("stop", { offset: "1", "stop-color": "#0c3f5e" }, g1);
  const pat = mk("pattern", { id: "wv", width: 60, height: 30, patternUnits: "userSpaceOnUse" }, defs);
  mk("path", { d: "M0 15 Q15 5 30 15 T60 15", fill: "none", stroke: "#ffffff22", "stroke-width": 2 }, pat);
  const fl = mk("filter", { id: "shadow", x: "-20%", y: "-20%", width: "140%", height: "140%" }, defs);
  mk("feDropShadow", { dx: 0, dy: 8, stdDeviation: 7, "flood-color": "#000", "flood-opacity": .55 }, fl);
  mk("rect", { x: -80, y: -80, width: W, height: H, fill: "url(#sea)" }, svg);
  const wv = mk("g", { class: "wave" }, svg); mk("rect", { x: -80, y: -80, width: W + 80, height: H, fill: "url(#wv)" }, wv);
  // vrhovi
  const V = []; for (let i = 0; i <= rows; i++) { V[i] = []; for (let j = 0; j <= cols; j++) { const edge = i === 0 || j === 0 || i === rows || j === cols; const a = edge ? 15 : 14; V[i][j] = [j * U + (R() - .5) * 2 * a, i * U + (R() - .5) * 2 * a]; } }
  const mids = {};
  const mid = (a, b, ia, ib, boundary) => {
    const k = ia < ib ? ia + "_" + ib : ib + "_" + ia; if (mids[k]) return mids[k];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, amp = boundary ? 20 : 11, j = (R() - .5) * 2 * amp;
    return mids[k] = [(a[0] + b[0]) / 2 - dy / L * j, (a[1] + b[1]) / 2 + dx / L * j];
  };
  const polys = [];
  for (let id = 0; id < cols * rows; id++) {
    const r = Math.floor(id / cols), c = id % cols, vi = (i, j) => i * (cols + 1) + j;
    const C = [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]], pts = [];
    for (let k = 0; k < 4; k++) {
      const [i1, j1] = C[k], [i2, j2] = C[(k + 1) % 4];
      const A = V[i1][j1], B = V[i2][j2];
      const bd = (i1 === i2 && (i1 === 0 || i1 === rows)) || (j1 === j2 && (j1 === 0 || j1 === cols));
      pts.push(A, mid(A, B, vi(i1, j1), vi(i2, j2), bd));
    }
    polys.push({ pts, cx: (V[r][c][0] + V[r][c + 1][0] + V[r + 1][c + 1][0] + V[r + 1][c][0]) / 4, cy: (V[r][c][1] + V[r][c + 1][1] + V[r + 1][c + 1][1] + V[r + 1][c][1]) / 4 });
  }
  const d = p => "M" + p.pts.map(q => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L") + "Z";
  // plaža + sjena
  const sh = mk("g", { filter: "url(#shadow)" }, svg);
  polys.forEach(p => mk("path", { d: d(p), fill: "#f4e7bd", stroke: "#f4e7bd", "stroke-width": 20, "stroke-linejoin": "round" }, sh));
  polys.forEach(p => mk("path", { d: d(p), fill: "#f4e7bd", stroke: "#fff6", "stroke-width": 26, "stroke-linejoin": "round", opacity: .35 }, svg));
  const gt = mk("g", { id: "tiles" }, svg);
  S.tiles.forEach(t => {
    const p = polys[t.id], g = mk("g", { class: "tile", "data-id": t.id }, gt);
    mk("path", { class: "ter", d: d(p), fill: KIND[t.kind][t.id % 2] }, g);
    mk("path", { class: "own", d: d(p), fill: "none" }, g);
    const dec = mk("g", { class: "dec", transform: `translate(${p.cx - 28} ${p.cy + 30})` }, g); drawDecor(dec, t.kind);
    const cr = mk("text", { class: "crd", x: p.cx - 28, y: p.cy - 30 }, g); cr.textContent = coordOf(t.id);
    const ic = mk("g", { class: "ico", transform: `translate(${p.cx} ${p.cy - 12})` }, g);
    const cg = mk("g", { class: "castleG" }, ic);
    mk("path", { class: "castle", d: "M-14 12V-6H-9V-2H-5V-6H5V-2H9V-6H14V12Z" }, cg); mk("path", { class: "door", d: "M-3 12V6a3 3 0 0 1 6 0V12Z" }, cg);
    const rg = mk("g", { class: "ruinG" }, ic);
    mk("path", { class: "ruin", d: "M-14 12V2L-8-3L-4 1L1-6L6 0L10-2L14 3V12Z" }, rg); mk("path", { class: "crack", d: "M0 12L-2 6L2 3L0-1" }, rg);
    mk("text", { class: "val", x: p.cx, y: p.cy + 28 }, g);
    const tw = mk("g", { class: "tw" }, g);
    for (let k = 0; k < 3; k++) mk("rect", { x: p.cx - 21 + k * 15, y: p.cy + 38, width: 12, height: 13, rx: 2 }, tw);
    mk("path", { class: "hl", d: d(p) }, g);
    g.addEventListener("click", () => onTile(t.id));
  });
  mapKey = S.map.seed + "_" + cols;
}
function renderMap() {
  if (mapKey !== S.map.seed + "_" + S.map.cols) buildMap();
  const opts = new Set(wingsMode ? S.wingsOptions : S.options);
  S.tiles.forEach(t => {
    const g = document.querySelector(`.tile[data-id="${t.id}"]`); if (!g) return;
    const own = g.querySelector(".own"), o = t.owner !== null ? S.players[t.owner].color : null;
    own.setAttribute("fill", o || "none"); own.setAttribute("fill-opacity", o ? .42 : 0); own.setAttribute("stroke", o || "none");
    g.querySelector(".castleG").style.display = t.base ? "" : "none"; g.querySelector(".ruinG").style.display = t.ruin && !t.base ? "" : "none";
    g.querySelector(".val").textContent = t.owner !== null ? t.value : "";
    const tw = g.querySelector(".tw"); tw.style.display = t.base ? "" : "none";
    tw.querySelectorAll("rect").forEach((r, k) => r.setAttribute("class", k < t.towers ? "" : "down"));
    g.querySelector(".dec").style.display = t.owner !== null ? "none" : "";
    g.classList.toggle("can", opts.has(t.id)); g.classList.toggle("canw", opts.has(t.id) && wingsMode);
    g.classList.toggle("sel", selected === t.id);
    const ch = S.challenge; g.style.opacity = ch && ch.tile !== null && ch.tile !== undefined && ch.tile !== t.id ? .6 : 1;
  });
}
function onTile(id) {
  const opts = wingsMode ? S.wingsOptions : S.options;
  if (S.turn !== S.you || S.challenge || !opts.includes(id)) { const t = S.tiles[id]; toast(`${coordOf(id)} (${t.name})${t.owner !== null ? ", " + S.players[t.owner].name + ", " + t.value : ", slobodno"}`); return; }
  selected = id; sfx.pick(); renderMap(); renderAction();
}

// ---------- panel akcije ----------
function renderAction() {
  const A = $("action"), mine = S.turn === S.you && !S.challenge;
  const who = S.turn >= 0 ? S.players[S.turn] : null;
  const timer = '<div class="tbar"><i id="pickBar"></i></div>';
  if (S.phase === "over") { A.innerHTML = `<h3>Igra završena</h3><p>Hvala na igri, kapetani!</p>`; return; }
  if (S.challenge) { const c = S.challenge; A.innerHTML = `<h3>Duel u toku</h3><p>${c.kind === "tiebreak" ? "Odlučuje se pobjednik..." : `${esc(S.players[c.att].name)} napada ${esc(S.players[c.def].name)} na polju ${coordOf(c.tile)}.`}</p>`; return; }
  if (!mine) { A.innerHTML = `<h3>Na potezu: ${who ? esc(who.name) : "..."}</h3><p>${S.phase === "base" ? "Postavlja tvrđavu." : S.phase === "expand" ? "Bira polje za širenje." : "Bira metu napada."}</p>${timer}`; return; }
  let head = "", txt = "";
  if (S.phase === "base") { head = "Postavi tvrđavu"; txt = "Dodirni slobodno polje (ne smije biti uz tuđu tvrđavu). Vrijedi 1000 bodova."; }
  else if (S.phase === "expand") {
    const adj = S.options.length && S.options.some(id => neighborsOf(id).some(n => S.tiles[n].owner === S.you));
    head = "Širi teritoriju"; txt = adj ? "Izaberi slobodno polje uz svoju teritoriju (+200)." : "Nema susjednih slobodnih polja, biraš bilo koje slobodno! (+200)";
  } else {
    head = "Tvoj napad"; txt = S.round === 1 ? "Krug 1: napadaš susjedne teritorije. Tvrđave su sigurne."
      : S.lastRound ? "ZADNJI KRUG: napadaš bilo koje tuđe polje!" : "Napadaš susjedne teritorije ili tvrđave.";
    if (wingsMode) txt = "Top dometa: biraš BILO KOJE tuđe polje (jednokratno).";
  }
  let sel = "";
  if (selected !== null) {
    const t = S.tiles[selected], o = t.owner !== null ? S.players[t.owner] : null;
    sel = `<div class="sel-card"><b>${coordOf(selected)} (${esc(t.name)})</b>${o ? `<br>Vlasnik: ${esc(o.name)} • vrijednost ${t.value}${t.base ? " • TVRĐAVA (3 duela)" : t.ruin ? " • ruševina (vrijedi 1000)" : ""}` : "<br>Slobodno polje"}</div>
      <button class="btn primary" id="btnGo">${S.phase === "attack" ? "Napadni!" : "Potvrdi"}</button>`;
  } else sel = `<p class="small">Označena polja pulsiraju, dodirni jedno.</p>`;
  const wb = S.wingsAllowed ? `<button class="btn ${wingsMode ? "danger" : ""}" id="btnWings">${wingsMode ? "Odustani od topa" : "Top dometa (1x u igri)"}</button>` : "";
  A.innerHTML = `<h3>${head}</h3><p>${txt}</p>${timer}${sel}${wb}`;
  if ($("btnGo")) $("btnGo").onclick = () => {
    if (selected === null) return;
    socket.emit(S.phase === "attack" ? "attack" : "pick", { tile: selected, wings: wingsMode }); selected = null; wingsMode = false;
  };
  if ($("btnWings")) $("btnWings").onclick = () => { wingsMode = !wingsMode; selected = null; renderMap(); renderAction(); };
}

// ---------- duel ----------
function renderDuel() {
  const c = S.challenge, M = $("duel");
  if (!c) { M.classList.add("hidden"); duelKey = ""; return; }
  M.classList.remove("hidden");
  const key = [c.kind, c.phase, c.tower, c.q && c.q.t, c.reveal ? 1 : 0].join("|");
  const part = c.participants.includes(S.you);
  const chip = i => `<span class="chip" style="--c:${S.players[i].color}">${esc(S.players[i].name)}</span>`;
  if (key !== duelKey) {
    duelKey = key; let h = "";
    if (c.kind === "tiebreak") h += `<div class="duelHead">Izjednačeno! Pitanje procjene za pobjedu: ${c.participants.map(chip).join(" ")}</div>`;
    else {
      const t = S.tiles[c.tile];
      h += `<div class="duelHead">${chip(c.att)} <span class="vs">napada</span> ${chip(c.def)}</div><div class="small">${coordOf(c.tile)} (${esc(t.name)})</div>`;
      if (c.base) h += `<div class="towers">Tvrđava <span class="pips">${[0, 1, 2].map(k => `<i class="${k < c.tower ? "on" : ""}"></i>`).join("")}</span> kula ${4 - c.tower}/3</div>`;
    }
    h += `<div class="qtext">${esc(c.q.t)}</div>`;
    if (c.phase === "mc" || (c.phase === "reveal" && c.q.o)) {
      const rv = c.reveal;
      h += `<div class="opts">` + c.q.o.map((o, i) => {
        let cls = "", who = "";
        if (rv) { cls = i === rv.correct ? "right" : (Object.values(rv.answers).includes(i) ? "wrong" : ""); who = Object.entries(rv.answers).filter(([, v]) => v === i).map(([p]) => `<i style="--c:${S.players[p].color}"></i>`).join(""); }
        else if (c.myAnswer === i) cls = "mine";
        return `<button class="opt ${cls}" data-l="${"ABCD"[i]}" data-i="${i}" ${rv || !part || c.myAnswer !== null ? "disabled" : ""}>${esc(o)}<span class="who">${who}</span></button>`;
      }).join("") + `</div>`;
    } else if (c.phase === "guess") {
      h += part ? `<div class="guessBox"><label>Upiši broj (najbliži pobjeđuje, a ako je isto, brži)</label><input id="gIn" type="number" inputmode="numeric" placeholder="Tvoja procjena"><button class="btn primary" id="gGo">Pošalji procjenu</button></div>` : `<div class="verdict">Procjenu daju: ${c.participants.map(chip).join(" ")}</div>`;
    } else if (c.phase === "reveal" && c.reveal && c.reveal.truth !== undefined) {
      const rv = c.reveal;
      h += `<div class="small" style="text-align:center">Tačan odgovor</div><div class="truth">${rv.truth.toLocaleString("bs")}</div>`
        + `<div class="alist">` + c.participants.map(i => `<div style="--c:${S.players[i].color}"><span>${esc(S.players[i].name)}</span><b>${rv.answers[i] !== undefined ? Number(rv.answers[i]).toLocaleString("bs") : "/"}</b></div>`).join("") + `</div>`;
    }
    if (c.reveal) h += `<div class="verdict">${esc(c.reveal.text)}</div>`;
    else h += `<div class="tbar"><i id="duelBar"></i></div><div class="small" id="waitTxt" style="text-align:center"></div>`;
    $("duelSheet").innerHTML = h;
    $("duelSheet").querySelectorAll(".opt").forEach(b => b.onclick = () => {
      socket.emit("answer", +b.dataset.i); sfx.pick();
      $("duelSheet").querySelectorAll(".opt").forEach(x => { x.disabled = true; x.classList.toggle("mine", x === b); });
    });
    if ($("gGo")) { const go = () => { const v = $("gIn").value; if (v === "") return; socket.emit("answer", Number(v)); $("gIn").disabled = true; $("gGo").disabled = true; sfx.pick(); }; $("gGo").onclick = go; $("gIn").onkeydown = e => { if (e.key === "Enter") go(); }; setTimeout(() => $("gIn") && $("gIn").focus(), 150); }
  }
  const w = $("waitTxt");
  if (w) {
    const left = c.participants.filter(i => !c.answered.includes(i));
    w.textContent = !part ? "Gledaš duel..." : c.answered.includes(S.you) ? (left.length ? "Odgovor poslan. Čekamo ostale..." : "") : "";
  }
}

function renderLog() { $("log").innerHTML = S.log.map(l => `<div>${esc(l)}</div>`).join(""); $("log").parentElement.scrollTop = 1e6; }

function renderOver() {
  const M = $("over");
  if (S.phase !== "over") { M.classList.add("hidden"); return; }
  M.classList.remove("hidden");
  const rank = S.players.slice().sort((a, b) => b.score - a.score);
  const w = S.players[S.winner];
  $("overSheet").innerHTML = `<div class="small" style="text-align:center">Pobjednik partije</div><div class="winner">${esc(w.name)}<br>je kralj ostrva!</div>`
    + rank.map((p, i) => `<div class="rank" style="--c:${p.color}">${i + 1}. ${esc(p.name)}${p.alive ? "" : " (ispao)"}<span class="sc">${p.score}</span></div>`).join("")
    + (S.isHost ? `<button class="btn primary" id="btnAgain">Nova partija (isti brod)</button>` : `<div class="small" style="text-align:center;margin-top:10px">Čekamo da domaćin pokrene novu partiju...</div>`)
    + `<button class="btn ghost" id="btnExit">Izlaz</button>`;
  if ($("btnAgain")) $("btnAgain").onclick = () => socket.emit("again");
  $("btnExit").onclick = () => { localStorage.removeItem(LS); location.href = location.pathname; };
}

// ---------- tajmeri (animacija trake) ----------
setInterval(() => {
  if (!S) return;
  const set = (el, deadline, total) => { if (el) el.style.width = Math.max(0, Math.min(100, (deadline - nowS()) / total * 100)) + "%"; };
  if (S.challenge && !S.challenge.reveal) set($("duelBar"), S.challenge.deadline, (S.settings.seconds + (S.challenge.phase === "guess" ? 10 : 0)) * 1000);
  else if (S.pickDeadline) set($("pickBar"), S.pickDeadline, 45000);
}, 120);

// ---------- cutscene ----------
const CUT_FILES = ["crveni-plavi", "crveni-zeleni", "plavi-crveni", "plavi-zeleni", "zeleni-crveni", "zeleni-plavi", "pobjeda-crveni", "pobjeda-plavi", "pobjeda-zeleni"];
window.addEventListener("load", () => setTimeout(() => CUT_FILES.forEach(n => { const i = new Image(); i.src = "cutscenes/" + n + ".jpeg"; }), 800));
function renderCut() {
  const el = $("cut"), c = S.cutscene; el.onclick = () => el.classList.add("hidden");
  if (!c) { el.classList.add("hidden"); el.classList.remove("show"); cutKey = ""; return; }
  const key = [c.type, c.file, c.att, c.def, c.tile, c.winner].join("|");
  if (key === cutKey) return;
  cutKey = key;
  const art = $("cutArt"), gen = !c.file;
  $("cutImg").style.display = gen ? "none" : ""; art.style.display = gen ? "" : "none";
  if (gen) {
    const P = S.players, col = i => (P[i] ? P[i].color : "#e3a921");
    $("cutBg").style.filter = "none";
    $("cutBg").style.backgroundImage = c.type === "win" ? `radial-gradient(circle at 50% 40%, ${col(c.winner)}, #0b2a3f 75%)` : `linear-gradient(115deg, ${col(c.att)} 0 49%, #fff 49% 51%, ${col(c.def)} 51% 100%)`;
    art.innerHTML = c.type === "win" ? '<div class="crown">&#9819;</div><div class="big">POBJEDA!</div>' : `<div class="big">${esc(P[c.att].name)}</div><div class="swords">&#9876;</div><div class="big">${esc(P[c.def].name)}</div>`;
  } else { $("cutBg").style.filter = ""; $("cutImg").src = c.file; $("cutBg").style.backgroundImage = `url("${c.file}")`; }
  const chip = i => `<span class="chip" style="--c:${S.players[i].color}">${esc(S.players[i].name)}</span>`;
  $("cutCap").innerHTML = c.type === "win"
    ? `${chip(c.winner)} <span class="cutTxt">je kralj ostrva!</span>`
    : `${chip(c.att)} <span class="cutTxt">napada</span> ${chip(c.def)}`;
  el.classList.remove("hidden", "show"); el.classList.toggle("win", c.type === "win");
  void el.offsetWidth; el.classList.add("show");
  if (c.type === "win") { sfx.win(); winPlayed = true; } else sfx.hit();
  if (navigator.vibrate && c.type !== "win") navigator.vibrate(60);
}

// ---------- visina trake akcije na mobitelu ----------
if (window.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty("--abh", $("action").offsetHeight + "px")).observe($("action"));
