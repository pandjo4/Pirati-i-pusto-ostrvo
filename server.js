const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static("public"));
app.get("/health", (_, res) => res.json({ status: "ok" }));

const rooms = new Map();
const COLORS = ["#e65b4f", "#3f83c5", "#d7a33c"];
const NAMES = ["Crveni Jastreb", "Plava Oluja", "Zlatni Zub"];
const TOTAL = 18;
const neighbors = id => {
  const r = Math.floor(id / 3), c = id % 3, out = [];
  if (r > 0) out.push(id - 3);
  if (r < 5) out.push(id + 3);
  if (c > 0) out.push(id - 1);
  if (c < 2) out.push(id + 1);
  return out;
};
function publicRoom(room) {
  return {
    code: room.code, settings: room.settings, phase: room.phase, round: room.round,
    players: room.players.map(p => ({id:p.id,name:p.name,color:p.color,score:p.score,alive:p.alive,connected:p.connected,base:p.base})),
    tiles: room.tiles, current: room.current, challenge: room.challenge ? {
      type:room.challenge.type, tile:room.challenge.tile, attacker:room.challenge.attacker,
      defender:room.challenge.defender, question:room.challenge.question,
      deadline:room.challenge.deadline, answered: Object.keys(room.challenge.answers)
    } : null, message: room.message, winner: room.winner
  };
}
function emitRoom(room) { io.to(room.code).emit("state", publicRoom(room)); }
function getRoom(socket) { return socket.data.room && rooms.get(socket.data.room); }
function sendError(s, msg) { s.emit("notice", msg); }
function makeRoom(socket, data) {
  const code = crypto.randomBytes(3).toString("hex").toUpperCase();
  const room = {
    code, host:socket.id, settings:{ count:Number(data.count)===3?3:2, seconds:[10,15,20,30].includes(Number(data.seconds))?Number(data.seconds):20, rounds:[6,12,18,24].includes(Number(data.rounds))?Number(data.rounds):12 },
    players:[], tiles:Array.from({length:TOTAL},(_,i)=>({id:i,owner:null,points:200,base:false,towers:0})),
    phase:"lobby", round:0, current:0, challenge:null, message:"Čekamo posadu...", winner:null, timer:null, questionBag:[]
  };
  rooms.set(code,room); joinRoom(socket,code,data.name); room.host=socket.id; emitRoom(room);
}
function joinRoom(socket, code, name) {
  const room=rooms.get(String(code||"").trim().toUpperCase());
  if (!room) return sendError(socket,"Soba s tim kodom ne postoji.");
  if (room.phase!=="lobby") return sendError(socket,"Partija je već počela.");
  if (room.players.length>=room.settings.count) return sendError(socket,"Soba je puna.");
  const p={id:socket.id,name:String(name||"Pirat").trim().slice(0,18)||"Pirat",color:COLORS[room.players.length],score:0,alive:true,connected:true,base:null};
  room.players.push(p); socket.join(room.code); socket.data.room=room.code;
  room.message=`${p.name} se pridružio posadi.`;
  emitRoom(room);
}
function pickQuestion(room) {
  if (!room.questionBag.length) room.questionBag=Array.from({length:global.questions.length},(_,i)=>i).sort(()=>Math.random()-.5);
  return global.questions[room.questionBag.pop()];
}
function startGame(room) {
  if (room.players.length!==room.settings.count) return;
  room.phase="bases"; room.current=0; room.message="Postavite zamkove na slobodna polja ostrva.";
  emitRoom(room);
}
function startChallenge(room, type, tile, attacker, defender=null) {
  if (room.challenge) return;
  const q=pickQuestion(room);
  room.challenge={type,tile,attacker,defender,question:q,answers:{},started:Date.now(),deadline:Date.now()+room.settings.seconds*1000};
  room.message="Vrijeme je za brojčani izazov!";
  emitRoom(room);
  clearTimeout(room.timer);
  room.timer=setTimeout(()=>resolveChallenge(room),room.settings.seconds*1000+100);
}
function resolveChallenge(room) {
  const ch=room.challenge; if(!ch) return;
  const contenders=ch.type==="attack"?[ch.attacker,ch.defender]:room.players.map(p=>p.id).filter(id=>room.players.find(p=>p.id===id)?.alive);
  const valid=contenders.map(id=>({id,ans:ch.answers[id]})).filter(x=>x.ans && Number.isFinite(x.ans.value));
  valid.sort((a,b)=>Math.abs(a.ans.value-ch.question.a)-Math.abs(b.ans.value-ch.question.a) || a.ans.time-b.ans.time);
  const winner=valid[0]?.id || null;
  const attacker=room.players.find(p=>p.id===ch.attacker);
  const defender=room.players.find(p=>p.id===ch.defender);
  const tile=room.tiles[ch.tile];
  let explanation=`Tačan odgovor: ${ch.question.a}. ${ch.question.e}`;
  if(ch.type==="claim") {
    if(winner) {
      tile.owner=winner; tile.points=200; tile.base=false; tile.towers=0;
      room.players.find(p=>p.id===winner).score+=200;
      explanation=`${room.players.find(p=>p.id===winner).name} osvaja neutralnu teritoriju i dobija 200 bodova. `;
    } else explanation="Niko nije odgovorio. Teritorija ostaje neutralna. ";
  } else if(ch.type==="attack") {
    if(winner===ch.attacker) {
      if(tile.base && tile.towers>0) {
        tile.towers--; attacker.score+=250;
        if(tile.towers===0) {
          const loot=room.players.filter(p=>p.id===tile.owner).reduce((s,p)=>s+p.score,0);
          const old=tile.owner; const loser=room.players.find(p=>p.id===old);
          if(loser){loser.alive=false;loser.score=0;}
          room.tiles.forEach(t=>{if(t.owner===old){t.owner=ch.attacker;t.points=400;t.base=false;t.towers=0;}});
          attacker.score+=loot;
          explanation+=`${attacker.name} ruši posljednju kulu i preuzima teritorije ${loser?.name||"protivnika"}! `;
        } else explanation+=`${attacker.name} ruši jednu kulu zamka. Preostalo kula: ${tile.towers}. `;
      } else {
        const old=tile.owner; const victim=room.players.find(p=>p.id===old);
        tile.owner=ch.attacker; tile.points=400; tile.base=false; tile.towers=0;
        attacker.score+=400; if(victim) victim.score=Math.max(0,victim.score-200);
        explanation+=`${attacker.name} osvaja teritoriju za 400 bodova. `;
      }
    } else if(winner===ch.defender) {
      defender.score+=100; explanation+=`${defender.name} uspješno brani teritoriju i dobija 100 bodova. `;
    } else explanation+="Niko nije pogodio dovoljno blizu; vlasništvo ostaje nepromijenjeno. ";
  }
  room.round++;
  room.challenge=null; clearTimeout(room.timer);
  const alive=room.players.filter(p=>p.alive);
  const owners=new Set(room.tiles.filter(t=>t.owner!==null).map(t=>t.owner));
  if(alive.length===1) {room.phase="ended";room.winner=alive[0].id;room.message=`${alive[0].name} je jedini vladar ostrva! ${explanation}`;}
  else if(room.round>=room.settings.rounds) {room.phase="ended";room.winner=[...alive].sort((a,b)=>b.score-a.score)[0]?.id;room.message=`Partija je završena. ${explanation}`;}
  else {room.phase="playing";room.message=explanation; room.current=(room.current+1)%room.players.length;}
  emitRoom(room);
}
io.on("connection", socket=>{
  socket.on("create",data=>makeRoom(socket,data||{}));
  socket.on("join",data=>joinRoom(socket,data?.code,data?.name));
  socket.on("start",()=>{
    const r=getRoom(socket); if(!r)return;
    if(r.host!==socket.id)return sendError(socket,"Samo kreator sobe može pokrenuti partiju.");
    if(r.players.length!==r.settings.count)return sendError(socket,"Čekamo da se pridruže svi igrači.");
    startGame(r);
  });
  socket.on("placeBase",id=>{
    const r=getRoom(socket); if(!r||r.phase!=="bases")return;
    const p=r.players.find(x=>x.id===socket.id);
    if(!p||p.base!==null||!Number.isInteger(id)||id<0||id>=18||r.tiles[id].owner!==null)return sendError(socket,"To polje nije dostupno za zamak.");
    p.base=id; r.tiles[id]={id,owner:p.id,points:1000,base:true,towers:3};
    if(r.players.every(x=>x.base!==null)) {
      r.phase="expansion"; r.current=0; r.message="Svaki kapetan bira jednu besplatnu susjednu teritoriju.";
    } else r.message=`${p.name} je postavio zamak.`;
    emitRoom(r);
  });
  socket.on("expand",id=>{
    const r=getRoom(socket); if(!r||r.phase!=="expansion")return;
    const p=r.players[r.current]; if(!p||p.id!==socket.id)return sendError(socket,"Sačekaj svoj red.");
    if(!Number.isInteger(id)||id<0||id>=18||r.tiles[id].owner!==null||!neighbors(id).some(n=>r.tiles[n].owner===p.id))return sendError(socket,"Izaberi slobodno polje uz svoju teritoriju.");
    r.tiles[id].owner=p.id;r.tiles[id].points=200;p.score+=200;
    r.current=(r.current+1)%r.players.length;
    if(r.players.every(x=>x.base!==null) && r.players.every(x=>r.tiles.some(t=>t.owner===x.id && !t.base))) {
      r.phase="playing";r.current=0;r.message="Podjela ostrva je počela. Izaberi susjednu neutralnu teritoriju.";
    } else r.message="Teritorija je zauzeta. Sljedeći kapetan je na potezu.";
    emitRoom(r);
  });
  socket.on("claim",id=>{
    const r=getRoom(socket); if(!r||r.phase!=="playing"||r.challenge)return;
    const p=r.players[r.current];
    if(!p||p.id!==socket.id)return sendError(socket,"Nije tvoj red.");
    if(!Number.isInteger(id)||id<0||id>=18||r.tiles[id].owner!==null||!neighbors(id).some(n=>r.tiles[n].owner===p.id))return sendError(socket,"Možeš birati samo neutralnu teritoriju uz svoju.");
    startChallenge(r,"claim",id,p.id);
  });
  socket.on("attack",id=>{
    const r=getRoom(socket); if(!r||r.phase!=="playing"||r.challenge)return;
    const p=r.players[r.current]; if(!p||p.id!==socket.id)return sendError(socket,"Nije tvoj red.");
    const t=r.tiles[id], target=r.players.find(x=>x.id===t?.owner);
    if(!t||!target||target.id===p.id||!target.alive||!neighbors(id).some(n=>r.tiles[n].owner===p.id))return sendError(socket,"Napad mora biti na susjednu protivničku teritoriju.");
    startChallenge(r,"attack",id,p.id,target.id);
  });
  socket.on("answer",value=>{
    const r=getRoom(socket),ch=r?.challenge;if(!ch)return;
    const allowed=ch.type==="claim"?r.players.some(p=>p.id===socket.id&&p.alive):[ch.attacker,ch.defender].includes(socket.id);
    if(!allowed||ch.answers[socket.id])return;
    const num=Number(value); if(!Number.isFinite(num)||!Number.isSafeInteger(num))return sendError(socket,"Unesi cijeli broj.");
    ch.answers[socket.id]={value:num,time:Date.now()-ch.started};
    emitRoom(r);
    const expected=ch.type==="claim"?r.players.filter(p=>p.alive).length:2;
    if(Object.keys(ch.answers).length>=expected)resolveChallenge(r);
  });
  socket.on("disconnect",()=>{
    const r=getRoom(socket); if(!r)return;
    const p=r.players.find(x=>x.id===socket.id); if(p)p.connected=false;
    emitRoom(r);
  });
});
const path=require("path");
const qfile=path.join(__dirname,"public","questions.js");
// Browser question data is mirrored server-side from generated JSON module:
global.questions = require("./questions-data.json");
const PORT=process.env.PORT||3000;
server.listen(PORT,"0.0.0.0",()=>console.log(`Pirati i pusto ostrvo slušaju na ${PORT}`));
