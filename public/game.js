const socket=io();
const $=id=>document.getElementById(id);
let state=null, me=null, timerInterval=null, soundOn=false, audio=null;
const colors=["#e65b4f","#3f83c5","#4fa36b"];
$("createForm").addEventListener("submit",e=>{e.preventDefault();socket.emit("create",{name:$("createName").value,count:$("playerCount").value,seconds:$("seconds").value,rounds:$("rounds").value});});
$("joinForm").addEventListener("submit",e=>{e.preventDefault();socket.emit("join",{name:$("joinName").value,code:$("roomCode").value});});
$("answerForm").addEventListener("submit",e=>{e.preventDefault();socket.emit("answer",$("answerInput").value);$("answerInput").disabled=true;$("answerForm").querySelector("button").disabled=true;$("answeredText").textContent="Odgovor je poslan. Čekamo ostale kapetane...";});
$("soundBtn").onclick=()=>{soundOn=!soundOn;$("soundBtn").textContent=`♪ Zvuk: ${soundOn?"uključen":"isključen"}`;if(soundOn){audio=audio||new(window.AudioContext||window.webkitAudioContext)();tone(180,.12);}};
function tone(freq,dur){if(!soundOn||!audio)return;const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=freq;o.connect(g);g.connect(audio.destination);g.gain.setValueAtTime(.04,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+dur);o.start();o.stop(audio.currentTime+dur);}
socket.on("connect",()=>{me=socket.id;});
socket.on("notice",msg=>alert(msg));
socket.on("state",s=>{state=s;if(!me)me=socket.id;render();});
function render(){
 $("lobbyScreen").classList.toggle("hidden",!!state);
 $("gameScreen").classList.toggle("hidden",!state);
 if(!state)return;
 $("roomLabel").textContent=state.code;$("phaseLabel").textContent=phaseName(state.phase);
 $("status").textContent=state.message||"";
 $("players").innerHTML=state.players.map(p=>`<div class="player"><span class="flag" style="background:${p.color}"></span><div class="player-info"><b>${esc(p.name)} ${p.id===me?"(ti)":""}</b><small>${p.left?"Napustio igru":(p.alive?"U igri":"Ispao")+" · "+(p.connected?"Povezan":"Prekinuta veza")}</small></div><span class="score">${p.score}</span></div>`).join("");
 renderMap();renderActions();renderChallenge();
}
function phaseName(p){return ({lobby:"Čekanje posade",bases:"Postavljanje zamkova",expansion:"Početna ekspanzija",playing:"Bitka za ostrvo",ended:"Partija završena"})[p]||p;}
function renderMap(){
 const map=$("map");map.innerHTML="";
 for(let r=0;r<8;r++)for(let c=0;c<5;c++){
  const inner=r>=1&&r<=6&&c>=1&&c<=3;
  if(!inner){const sea=document.createElement("div");sea.className="sea-cell";sea.textContent=["〰","≈","✦"][((r*5+c)%3)];map.append(sea);continue;}
  const id=(r-1)*3+(c-1),t=state.tiles[id],owner=state.players.find(p=>p.id===t.owner);
  const b=document.createElement("button");b.className=`tile ${t.owner===null?"neutral":""} ${t.base?"base":""}`;
  const terrain=["🌴","⛵","🪨","🌿","🏝️","⚓"][(id*7)%6];
  b.innerHTML=`<span class="terrain">${t.base?"🏰":terrain}</span><span class="tile-name">${t.owner===null?"Slobodna":esc(owner?.name||"Teritorija")}</span><span class="tile-points">${t.points} bod.</span>${t.base?`<span class="tower">${"◆".repeat(t.towers)}${"◇".repeat(3-t.towers)}</span>`:""}${owner?`<i class="owner-dot" style="background:${owner.color}"></i>`:""}`;
  b.title=`Polje ${id+1} · ${t.owner===null?"Neutralno":owner?.name} · ${t.points} bodova`;
  b.onclick=()=>selectTile(id);map.append(b);
 }
}
function renderActions(){
 const a=$("actionPanel");a.innerHTML="";
 if(state.phase==="lobby"){
  const p=document.createElement("p");p.textContent=`Kod sobe: ${state.code}. Igrači: ${state.players.length}/${state.settings.count}. Kreator može pokrenuti partiju kada se svi pridruže.`;a.append(p);
  if(state.players[0]?.id===me){const b=button("Pokreni partiju","primary",()=>socket.emit("start"));a.append(b);}
 }else if(state.phase==="bases"){
  const p=document.createElement("p");p.textContent="Klikni na bilo koje slobodno polje ostrva i postavi svoj zamak. Svaki zamak počinje s tri kule.";a.append(p);
 }else if(state.phase==="expansion"){
  const p= document.createElement("p");const current=state.players[state.current];p.textContent=`${current?.name||"Kapetan"} bira besplatnu susjednu teritoriju.`;a.append(p);
 }else if(state.phase==="playing"){
  const current=state.players[state.current];
  const p=document.createElement("p");p.textContent=`Na potezu: ${current?.name||"Kapetan"}. Izaberi neutralno susjedno polje za osvajanje ili protivničko za napad.`;a.append(p);
 }else if(state.phase==="ended"){
  const win=state.players.find(p=>p.id===state.winner);const p=document.createElement("p");p.textContent=`🏆 Pobjednik: ${win?.name||"Nema pobjednika"}. Konačni poredak prikazan je u posadama.`;a.append(p);
 }
}
function button(label,cls,fn){const b=document.createElement("button");b.className=cls;b.textContent=label;b.onclick=fn;return b;}
function selectTile(id){
 if(!state)return;
 if(state.phase==="bases")socket.emit("placeBase",id);
 else if(state.phase==="expansion")socket.emit("expand",id);
 else if(state.phase==="playing"&&!state.challenge){
  const t=state.tiles[id],mePlayer=state.players.find(p=>p.id===me),current=state.players[state.current];
  if(current?.id!==me)return alert("Sačekaj svoj red.");
  if(t.owner===null)socket.emit("claim",id);
  else if(t.owner!==me)socket.emit("attack",id);
 }
}
function renderChallenge(){
 const ch=state.challenge,modal=$("questionModal");
 if(ch&&ch.type==="attack"){
  const key=`${ch.tile}:${ch.attacker}:${ch.deadline}`;
  if(key!==cutKey){cutKey=key;
   const ai=state.players.findIndex(p=>p.id===ch.attacker),di=state.players.findIndex(p=>p.id===ch.defender);
   if(ai>=0&&di>=0){modal.classList.add("hidden");clearInterval(timerInterval);playCutscene(ai,di);return;}}
  if(cutActive){modal.classList.add("hidden");return;}
 }
 modal.classList.toggle("hidden",!ch);
 if(!ch){clearInterval(timerInterval);$("answerInput").disabled=false;$("answerForm").querySelector("button").disabled=false;return;}
 $("questionText").textContent=ch.question.q;$("questionHint").textContent=ch.type==="attack"?"Napadač i branilac odgovaraju. Bliži odgovor pobjeđuje.":"Svi kapetani odgovaraju. Najbliži odgovor osvaja teritoriju.";
 const answered=ch.answered.includes(me);$("answerInput").disabled=answered;$("answerForm").querySelector("button").disabled=answered;
 $("answeredText").textContent=answered?"Odgovor je poslan.": "Odgovori prije isteka vremena.";
 clearInterval(timerInterval);const tick=()=>{const left=Math.max(0,Math.ceil((ch.deadline-Date.now())/1000));$("timer").textContent=left;if(left<=5)tone(440,.04);};tick();timerInterval=setInterval(tick,250);
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

// Izlazak iz sobe
$("leaveBtn").onclick=()=>{
 if(!state)return;
 const me_=state.players.find(p=>p.id===me);
 if(["bases","expansion","playing"].includes(state.phase)&&me_?.alive&&!confirm("Sigurno želiš napustiti partiju? Tvoje teritorije postaju neutralne, a ti ispadaš iz igre."))return;
 socket.emit("leave",()=>{state=null;hideCutscene();clearInterval(timerInterval);render();});
};
// Cutscene napada (traje 1 sekundu)
const CUT_KEYS=["crveni","plavi","zeleni"],CUT_MS=1000;
let cutMap={},cutImages={},cutKey=null,cutActive=false,cutTimer=null;
fetch("/cutscenes.json",{cache:"no-store"}).then(r=>r.json()).then(m=>{cutMap=m;Object.keys(m).forEach(k=>{const im=new Image();im.src=m[k];cutImages[k]=im;});}).catch(()=>{});
function clash(){tone(1500,.09);setTimeout(()=>tone(2300,.07),55);setTimeout(()=>tone(150,.2),25);}
function hideCutscene(){clearTimeout(cutTimer);cutActive=false;const el=$("cutscene");el.classList.add("hidden");el.classList.remove("play");}
function playCutscene(ai,di){
 const key=CUT_KEYS[ai]+"-"+CUT_KEYS[di],el=$("cutscene"),img=$("csImg"),fb=$("csFallback"),im=cutImages[key];
 if(im&&im.complete&&im.naturalWidth){img.src=im.src;img.classList.remove("hidden");fb.classList.add("hidden");}
 else{img.classList.add("hidden");fb.classList.remove("hidden");fb.style.setProperty("--a",colors[ai]);fb.style.setProperty("--d",colors[di]);$("csFbText").textContent=CUT_KEYS[ai].toUpperCase()+" NAPADA!";$("csFbSub").textContent=state.players[ai].name+" protiv "+state.players[di].name;}
 el.style.setProperty("--glow",colors[ai]);
 cutActive=true;el.classList.remove("hidden","play");void el.offsetWidth;el.classList.add("play");clash();
 clearTimeout(cutTimer);cutTimer=setTimeout(()=>{hideCutscene();if(state)renderChallenge();},CUT_MS);
}
