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
      <div class="n"><i class="hat">&#9760;</i>${esc(p.name)}</div><div class="s" data-v="${p.score}">${shown[p.idx] ?? p.score}</div>${bases ? hpBar(bases) : ""}
      <div class="m">${p.alive ? `<span title="Polja">${cnt} polja</span>` : "<span>ispao</span>"}${p.alive && p.wings && S.phase === "attack" ? '<span class="topTag" title="Top dometa">top</span>' : ""}${p.connected ? "" : '<span class="off">offline</span>'}</div></div>`;
  }).join("");
  S.players.forEach(p => countUp(p.idx, p.score));
}
const shown = {};
function countUp(i, to) {
  const from = shown[i] ?? to, t0 = performance.now(); shown[i] = from;
  const step = now => { const k = Math.min(1, (now - t0) / 700); shown[i] = Math.round(from + (to - from) * k); const el = document.querySelector(`.pc[data-i="${i}"] .s`); if (!el || +el.dataset.v !== to) return; el.textContent = shown[i]; el.classList.toggle("bump", k < 1); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
const hpBar = (n, hit) => `<span class="hp n${n}">${[0, 1, 2].map(k => `<i class="${k < n ? "on" : k === n && hit ? "break" : ""}"></i>`).join("")}</span>`;

// ---------- mapa ----------
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const add = (el, html) => el.insertAdjacentHTML("beforeend", html);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let P = [], prevT = null, lastDuel = null;
function coordOf(id) { return String.fromCharCode(65 + id % S.map.cols) + (Math.floor(id / S.map.cols) + 1); }
function neighborsOf(id) {
  const { cols, rows } = S.map, c = id % cols, r = Math.floor(id / cols), o = [];
  if (r > 0) o.push(id - cols); if (r < rows - 1) o.push(id + cols); if (c > 0) o.push(id - 1); if (c < cols - 1) o.push(id + 1); return o;
}
const palm = (x, y, s, d) => `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="3" cy="14" rx="10" ry="3" fill="#0003"/><path d="M0 14Q4 2 1-9" stroke="#80532a" stroke-width="3.5" fill="none" stroke-linecap="round"/><g class="sway" style="animation-delay:-${d}s"><path d="M1-9Q-10-18-17-6Q-8-11 1-9Q-6-24 8-23Q1-18 1-9Q11-22 19-11Q9-14 1-9Q15-9 14 3Q10-6 1-9Z" fill="#2f8f46" stroke="#16592b" stroke-width="1"/><circle cx="0" cy="-7" r="2.6" fill="#7a4a20"/><circle cx="4" cy="-7" r="2.6" fill="#93602c"/></g></g>`;
const peak = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cy="11" rx="20" ry="4" fill="#0003"/><path d="M-19 11L-3-17L15 11Z" fill="#8d8a93"/><path d="M-3-17L15 11H1Z" fill="#5f5c69"/><path d="M-3-17L-10-5L-5-8L-2-4L2-8L5-5Z" fill="#fff"/></g>`;
const bush = (x, y) => `<g transform="translate(${x} ${y})" fill="#3c9a4b"><circle cx="-5" cy="1" r="5"/><circle cx="5" cy="2" r="4"/><circle cy="-3" r="6" fill="#58b95a"/></g>`;
function decor(t, x, y, R) {
  const d = (R() * 4).toFixed(1);
  if (t.id === 8) return `<g transform="translate(${x + 24} ${y - 22})"><path d="M-22 14L-7-12H7L22 14Z" fill="#6b4a44"/><path d="M-7-12H7L4-3L1-7L-3 0Z" fill="#ff7a1a" class="glow"/>${[0, 1, 2].map(i => `<circle class="smoke" cy="-16" r="6" fill="#ddd" style="animation-delay:-${i * 1.3}s"/>`).join("")}</g>` + peak(x - 29, y + 20, .6);
  if (t.kind === "jungle") return palm(x + 28, y - 22, 1, d) + palm(x - 32, y + 8, .75, d / 2) + bush(x + 30, y + 22) + bush(x - 18, y + 34);
  if (t.kind === "rock") return peak(x + 25, y - 24, .85) + peak(x - 31, y + 14, .55) + `<path transform="translate(${x + 30} ${y + 24})" d="M-7 4L-4-4L4-5L8 4Z" fill="#6f6b76"/>`;
  if (t.kind === "swamp") return `<ellipse cx="${x - 20}" cy="${y + 25}" rx="19" ry="9" fill="#3f7d72"/><ellipse cx="${x + 28}" cy="${y - 20}" rx="14" ry="7" fill="#3f7d72"/>${[0, 1, 2].map(i => `<circle class="bubble" cx="${x - 28 + i * 8}" cy="${y + 27}" r="2.5" fill="#c8fff0" style="animation-delay:-${i}s"/>`).join("")}` + palm(x + 31, y + 12, .6, d);
  return palm(x + 29, y - 20, .8, d) + `<g transform="translate(${x - 29} ${y + 20})"><path d="M-9-2Q0-12 9-2V7H-9Z" fill="#9a5b24" stroke="#4a2a0c" stroke-width="1.5"/><path d="M-9 0H9" stroke="#ffd34d" stroke-width="2.5"/><circle class="glow" cy="1" r="2.5" fill="#fff6b0"/></g><path transform="translate(${x + 28} ${y + 25})" d="M0-7L2-2L7-2L3 1L5 6L0 3L-5 6L-3 1L-7-2L-2-2Z" fill="#f0844f"/>`;
}
const KIND = { sand: ["#ffe9a8", "#e8bd62"], jungle: ["#8fd36a", "#3e9348"], rock: ["#c9c3c6", "#8b8290"], swamp: ["#a6c77a", "#5d8456"] };
const fort = `<ellipse cy="14" rx="30" ry="6" fill="#0004"/>
<g class="t2"><path d="M-9 12V-22H-12V-30H-7V-26H-3V-30H3V-26H7V-30H12V-22H9V12Z"/><path class="flag" d="M0-30V-45L16-40L0-36"/></g>
<g class="t0"><path d="M-27 13V-10H-29V-18H-24V-15H-21V-18H-16V-15H-13V-10H-15V13Z"/><path class="flag" d="M-21-18V-31L-9-27L-21-23"/></g>
<g class="t1"><path d="M15 13V-10H13V-18H16V-15H21V-18H24V-15H29V-10H27V13Z"/><path class="flag" d="M21-18V-31L33-27L21-23"/></g>
<path class="wall" d="M-17 14V-3H-12V1H-6V-3H0V1H6V-3H12V1H17V14Z"/><path d="M-5 14V8a5 5 0 0 1 10 0V14Z" fill="#4a2a12"/><path d="M-2-17h4v7h-4zM-23-5h3v6h-3zM20-5h3v6h-3z" fill="#ffd34d"/>`;
function buildMap() {
  const { cols, rows, seed } = S.map, R = mulberry(seed), U = 100, svg = $("map");
  const W = cols * U + 160, H = rows * U + 160;
  svg.setAttribute("viewBox", `-80 -80 ${W} ${H}`);
  const V = []; for (let i = 0; i <= rows; i++) { V[i] = []; for (let j = 0; j <= cols; j++) V[i][j] = [j * U + (R() - .5) * 24, i * U + (R() - .5) * 24]; }
  const cache = {};
  const rough = (a, b, amp, n) => { if (!n) return [a]; const k = (R() - .5) * amp, m = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * k, (a[1] + b[1]) / 2 + (b[0] - a[0]) * k]; return rough(a, m, amp, n - 1).concat(rough(m, b, amp, n - 1)); };
  const edge = ([i, j], [k, l]) => {
    const x = i * (cols + 1) + j, y = k * (cols + 1) + l, key = Math.min(x, y) + "_" + Math.max(x, y);
    const [a, b] = x < y ? [V[i][j], V[k][l]] : [V[k][l], V[i][j]];
    const coast = (i === k && (i === 0 || i === rows)) || (j === l && (j === 0 || j === cols));
    const e = cache[key] || (cache[key] = rough(a, b, coast ? .34 : .22, 3).concat([b]));
    return (x < y ? e : e.slice().reverse()).slice(0, -1);
  };
  P = S.tiles.map(t => {
    const r = Math.floor(t.id / cols), c = t.id % cols, C = [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]];
    const pts = C.flatMap((p, k) => edge(p, C[(k + 1) % 4]));
    return { d: "M" + pts.map(q => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L") + "Z", x: C.reduce((s, [i, j]) => s + V[i][j][0] / 4, 0), y: C.reduce((s, [i, j]) => s + V[i][j][1] / 4, 0) };
  });
  const all = P.map(p => p.d).join("");
  const ring = (w, col, extra = "") => `<path d="${all}" fill="${col}" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" ${extra}/>`;
  const ship = (x, y, s, d) => `<g transform="translate(${x} ${y}) scale(${s})"><g class="sail" style="animation-delay:-${d}s"><path d="M-22 6H22L14 18H-14Z" fill="#6b3d18"/><path d="M0 6V-30" stroke="#3b2410" stroke-width="2.5"/><path d="M2-27Q22-16 2-2ZM-3-22Q-18-12-3-2Z" fill="#fff3d6"/><path d="M0-30L12-34L0-37Z" fill="#222"/><path d="M-30 20q8-5 15 0t15 0t15 0t15 0" stroke="#fff9" fill="none" stroke-width="2"/></g></g>`;
  svg.innerHTML = `<defs><radialGradient id="sea" gradientUnits="userSpaceOnUse" cx="150" cy="300" r="520"><stop stop-color="#27b3c4"/><stop offset=".55" stop-color="#11719b"/><stop offset="1" stop-color="#08324f"/></radialGradient>
  <pattern id="wv" width="70" height="40" patternUnits="userSpaceOnUse"><path d="M5 12q10-8 20 0t20 0M40 32q8-6 16 0t16 0" fill="none" stroke="#fff3" stroke-width="2" stroke-linecap="round"/></pattern>
  ${Object.entries(KIND).map(([k, [a, b]]) => `<radialGradient id="g_${k}" cx=".4" cy=".35" r=".75"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`).join("")}
  ${P.map((p, i) => `<clipPath id="cp${i}"><path d="${p.d}"/></clipPath>`).join("")}</defs>
  <rect x="-1500" y="-200" width="3300" height="${H + 400}" fill="url(#sea)"/><rect class="wave" x="-1500" y="-200" width="3400" height="${H + 400}" fill="url(#wv)"/>
  <g opacity=".22">${ring(86, "#7ff5e0")}</g><g opacity=".4">${ring(56, "#8ffbe6")}</g>
  <path class="foam" d="${all}" fill="none" stroke="#fff" stroke-width="40" stroke-linejoin="round"/><path d="${all}" fill="#1c9fb4" stroke="#1c9fb4" stroke-width="31" stroke-linejoin="round"/>
  <g transform="translate(0 13)">${ring(24, "#8a5a2b")}</g>${ring(24, "#ffedb5")}
  <g id="tiles"></g><g id="amb">${ship(-52, 120, .8, 0)}${ship(358, 410, .95, 3)}${ship(-55, 485, .55, 5)}
  <g transform="translate(352 90)"><path class="sail" d="M-10 5Q0-18 8 5Z" fill="#234b5e"/></g>
  <g transform="translate(150 -48)"><circle r="23" fill="#f6e7c1cc" stroke="#7a4a1c" stroke-width="3"/><path class="needle" d="M0-19L5 0L0 19L-5 0Z" fill="#c0392b"/><circle r="3" fill="#3b2410"/></g>
  ${[0, 1, 2].map(i => `<g transform="translate(0 ${70 + i * 190})"><path class="gull" style="animation-delay:-${i * 7}s" d="M-9 0q4.500-6 9 0q4.500-6 9 0" fill="none" stroke="#fff" stroke-width="2.2"/></g>`).join("")}
  ${[0, 1].map(i => `<g class="cloud" style="animation-delay:-${i * 31}s" fill="#fff" opacity=".13"><ellipse cy="${90 + i * 300}" rx="70" ry="24"/><ellipse cx="40" cy="${75 + i * 300}" rx="40" ry="22"/></g>`).join("")}</g><g id="fx"></g>`;
  S.tiles.forEach(t => {
    const p = P[t.id], { x, y } = p, g = mk("g", { class: "tile", "data-id": t.id }, svg.querySelector("#tiles"));
    add(g, `<path class="ter" d="${p.d}" fill="url(#g_${t.kind})"/><path class="own" d="${p.d}"/><path class="rim" d="${p.d}" clip-path="url(#cp${t.id})"/>
    <g class="dec">${decor(t, x, y, R)}</g><text class="crd" x="${x - 30}" y="${y - 30}">${coordOf(t.id)}</text>
    <g transform="translate(${x} ${y - 6})"><g class="castleG">${fort}</g><g class="ruinG"><path d="M-22 14V-4L-15-9L-10 0L-3-12L3 4L11-5L14 2L22-2V14Z" fill="#6d6258" stroke="#2a1a0a" stroke-width="1.5"/><circle class="smoke" cy="-8" r="6" fill="#555"/></g>
    <g class="flagG"><ellipse cy="12" rx="9" ry="3" fill="#0005"/><path d="M0 12V-24" stroke="#3b2410" stroke-width="3"/><path class="flag" d="M1-24Q10-29 17-22T28-21V-9Q22-6 16-10T1-9Z"/><circle cy="-25" r="3" fill="#ffd34d"/></g></g>
    <g class="badge" transform="translate(${x} ${y + 20})"><rect x="-24" y="-10" width="48" height="20" rx="10"/><text class="val" y="5.500"></text></g>
    <g class="hpb" transform="translate(${x + 5} ${y + 40})"><rect class="frame" x="-31" y="-8" width="62" height="16" rx="5"/>${[0, 1, 2].map(k => `<rect class="seg" x="${-23 + k * 17.500}" y="-5" width="16" height="10" rx="2"/>`).join("")}<path d="M-23-3H28" stroke="#fff6" stroke-width="2"/><path class="shield" d="M-41-9H-27V1Q-28 8-34 11Q-40 8-41 1Z"/></g>
    <path class="hl" d="${p.d}"/>`);
    g.addEventListener("click", () => onTile(t.id));
  });
  mapKey = seed + "_" + cols; prevT = null; lastDuel = null;
}
// ---------- efekti ----------
function fxEl(html, frames, ms, delay = 0) {
  const f = document.querySelector("#fx"); add(f, `<g style="opacity:0">${html}</g>`);
  const e = f.lastElementChild; e.animate(frames, { duration: ms, delay, easing: "ease-out" }).onfinish = () => e.remove();
}
function burst(id, color, boom, delay = 0) {
  if (calm.matches || !P[id]) return;
  const { x, y } = P[id], at = (dx, dy, s) => `translate(${x + dx}px,${y + dy}px) scale(${s})`;
  fxEl(`<circle r="30" fill="none" stroke="${color}" stroke-width="7"/>`, [{ opacity: 1, transform: at(0, 0, .2) }, { opacity: 0, transform: at(0, 0, 2.4) }], 800, delay);
  for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, r = 35 + Math.random() * 45; fxEl(`<circle r="${3 + Math.random() * 4}" fill="${boom && i % 2 ? "#ffb52e" : color}" stroke="#fff"/>`, [{ opacity: 1, transform: at(0, 0, 1) }, { opacity: 0, transform: at(Math.cos(a) * r, Math.sin(a) * r + 18, .3) }], 900, delay); }
  if (boom) setTimeout(() => { const m = $("map").parentElement; m.classList.remove("shake"); void m.offsetWidth; m.classList.add("shake"); }, delay);
}
function say(id, txt, delay = 0) {
  if (P[id]) fxEl(`<text class="fxt">${txt}</text>`, [0, 1, 1, 0].map((o, i) => ({ opacity: o, transform: `translate(${P[id].x}px,${P[id].y - i * 14}px)` })), 1700, delay);
}
function cannon(from, to) {
  if (calm.matches || !P[from]) return;
  const a = P[from], b = P[to], at = (x, y) => ({ opacity: 1, transform: `translate(${x}px,${y}px)` });
  fxEl(`<circle r="9" fill="#161616" stroke="#ffb52e" stroke-width="3"/>`, [at(a.x, a.y), at((a.x + b.x) / 2, Math.min(a.y, b.y) - 90), at(b.x, b.y)], 600);
}
function mapEvents() {
  const c = S.challenge, rv = c && c.reveal;
  if (rv && rv.attackerWon !== undefined) lastDuel = { att: c.att, tile: c.tile, won: rv.attackerWon };
  else if (!c && lastDuel) {
    const { att, tile, won } = lastDuel; lastDuel = null;
    const from = neighborsOf(tile).find(n => S.tiles[n].owner === att && !won) ?? S.tiles.find(t => t.owner === att && t.id !== tile)?.id;
    cannon(from, tile); burst(tile, won ? S.players[att].color : "#9fe8ff", won, 600); say(tile, won ? "Osvojeno!" : "Odbijeno!", 650);
  }
  if (prevT) S.tiles.forEach(t => {
    const o = prevT[t.id];
    if (t.towers < o.towers) { burst(t.id, "#ff5a2a", true); say(t.id, t.towers ? "Kula pada!" : "Tvrđava pala!"); }
    else if (o.owner === null && t.owner !== null) { burst(t.id, S.players[t.owner].color); say(t.id, "+" + t.value); }
  });
  prevT = S.tiles.map(t => ({ owner: t.owner, towers: t.towers }));
}
function renderMap() {
  if (mapKey !== S.map.seed + "_" + S.map.cols) buildMap();
  const opts = new Set(wingsMode ? S.wingsOptions : S.options), target = (S.challenge || S.cutscene || {}).tile;
  S.tiles.forEach(t => {
    const g = document.querySelector(`.tile[data-id="${t.id}"]`); if (!g) return;
    const q = s => g.querySelector(s), o = t.owner !== null ? S.players[t.owner].color : null;
    g.style.setProperty("--c", o || "transparent");
    q(".own").style.display = q(".rim").style.display = q(".badge").style.display = o ? "" : "none";
    q(".castleG").style.display = q(".hpb").style.display = t.base ? "" : "none";
    q(".ruinG").style.display = t.ruin && !t.base ? "" : "none";
    q(".flagG").style.display = o && !t.base && !t.ruin ? "" : "none";
    q(".val").textContent = o ? t.value : ""; q(".dec").style.opacity = o ? .45 : 1;
    q(".hpb").setAttribute("data-hp", t.towers);
    g.querySelectorAll(".seg").forEach((s, k) => s.classList.toggle("down", k >= t.towers));
    [0, 1, 2].forEach(k => q(".t" + k).classList.toggle("down", k >= t.towers));
    g.classList.toggle("can", opts.has(t.id)); g.classList.toggle("canw", opts.has(t.id) && wingsMode);
    g.classList.toggle("sel", selected === t.id || target === t.id);
    g.style.opacity = S.challenge && target != null && target !== t.id ? .65 : 1;
  });
  mapEvents();
}
const SVGNS = "http://www.w3.org/2000/svg";
const mk = (tag, attrs = {}, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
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
      if (c.base) h += `<div class="towers"><span>Tvrđava</span>${hpBar(c.tower, true)}<span>${c.tower}/3</span></div>`;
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
  $("overSheet").innerHTML = Array.from({ length: 28 }, (_, i) => `<i class="coin" style="left:${(i * 37) % 100}%;animation-delay:${(i % 9) * .35}s"></i>`).join("") + `<div class="small" style="text-align:center">Pobjednik partije</div><div class="winner">${esc(w.name)}<br>je kralj ostrva!</div>`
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
  $("cut").style.setProperty("--c", (S.players[c.type === "win" ? c.winner : c.att] || {}).color || "#e3a921");
  const art = $("cutArt"), gen = !c.file;
  $("cutImg").style.display = gen ? "none" : ""; art.style.display = gen ? "" : "none";
  if (gen) {
    const P = S.players, col = i => (P[i] ? P[i].color : "#e3a921");
    art.style.background = c.type === "win" ? `radial-gradient(circle at 50% 40%, ${col(c.winner)}, #0b2a3f 75%)` : `linear-gradient(115deg, ${col(c.att)} 0 49%, #fff 49% 51%, ${col(c.def)} 51% 100%)`;
    art.innerHTML = c.type === "win" ? '<div class="crown">&#9819;</div><div class="big">POBJEDA!</div>' : `<div class="big">${esc(P[c.att].name)}</div><div class="swords">&#9876;</div><div class="big">${esc(P[c.def].name)}</div>`;
  } else $("cutImg").src = c.file;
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
