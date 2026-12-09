// Simulacija: botovi igraju kompletnu partiju (FAST=1 node server.js u drugom terminalu, pa npm test)
const { io } = require("socket.io-client");
const N = +process.env.PLAYERS || 3, URL = "http://localhost:" + (process.env.PORT || 3000);
const bots = [];
let code = null, finished = false, errors = [];
function mkBot(i) {
  const s = io(URL, { forceNew: true }); const b = { s, i, st: null, acted: "" };
  s.on("notice", m => errors.push(`bot${i}: ${m}`));
  s.on("joined", d => { if (i === 0) code = d.code; });
  s.on("state", st => {
    b.st = st;
    if (st.phase === "lobby" && i === 0 && st.players.length === N) setTimeout(() => s.emit("start"), 100);
    if (st.phase === "over") { if (!finished) { finished = true; report(st); } return; }
    const key = JSON.stringify([st.phase, st.turn, st.round, st.challenge && [st.challenge.phase, st.challenge.q && st.challenge.q.t], st.tiles.map(t => t.owner + ":" + t.towers + ":" + t.value).join()]);
    if (b.acted === key) return; b.acted = key;
    const c = st.challenge;
    if (c && c.participants.includes(st.you) && c.myAnswer === null && (c.phase === "mc" || c.phase === "guess")) {
      setTimeout(() => s.emit("answer", c.phase === "mc" ? Math.floor(Math.random() * 4) : Math.floor(Math.random() * 3000)), 10 + Math.random() * 30);
    } else if (!c && st.turn === st.you && st.options.length) {
      const useWings = st.wingsAllowed && Math.random() < .3 && st.wingsOptions.length;
      const pool = useWings ? st.wingsOptions : st.options;
      const tile = pool[Math.floor(Math.random() * pool.length)];
      setTimeout(() => s.emit(st.phase === "attack" ? "attack" : "pick", { tile, wings: !!useWings }), 5);
    }
  });
  return b;
}
function report(st) {
  console.log("KRAJ. Pobjednik:", st.players[st.winner].name, "| bodovi:", st.players.map(p => p.name + "=" + p.score + (p.alive ? "" : "(eliminisan)")).join(", "));
  console.log("Mapa", st.map.cols + "x" + st.map.rows, "| neposjednuta polja:", st.tiles.filter(t => t.owner === null).length);
  console.log("Zadnji dnevnik:\n  " + st.log.slice(-6).join("\n  "));
  console.log(errors.length ? "GREŠKE:\n" + errors.join("\n") : "Nema grešaka.");
  bots.forEach(b => b.s.close()); process.exit(errors.length ? 1 : 0);
}
bots.push(mkBot(0));
bots[0].s.on("connect", () => bots[0].s.emit("create", { name: "Bot0", seconds: 15, rounds: +process.env.ROUNDS || 4 }));
bots[0].s.on("joined", () => { for (let i = 1; i < N; i++) { const b = mkBot(i); bots.push(b); b.s.on("connect", () => b.s.emit("join", { name: "Bot" + i, code })); } });
setTimeout(() => { console.log("TIMEOUT – partija nije završena"); const st = bots[0].st; console.log(st && st.phase, st && st.message, errors); process.exit(2); }, 90000);
