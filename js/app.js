/* ============================================================
   ARC TROOPER DASHBOARD v3
   ------------------------------------------------------------
   Site prive : sans connexion Steam, on ne voit que l'ecran de
   connexion, et la base refuse toute lecture.
   Deux sortes de comptes :
   - Alpha (liste tr_editors) : voit tout, modifie, valide.
     Un Alpha « admin » gere aussi les comptes Alpha.
   - Trooper (Steam ID renseigne sur sa fiche) : voit le site,
     envoie rapports et entrainements (en attente), declare
     ses propres absences.
   ============================================================ */
const SUPA_URL="https://fqmetvmsecearasbemjs.supabase.co";
const SUPA_KEY="sb_publishable_zIZW7JWDz6wlfTxM82o8yQ_P4fsXHuC";   // cle publique
const STEAM_FN=SUPA_URL+"/functions/v1/steam-login";
const SITE_URL="https://arc-trooper-dashboard.github.io/";
const TOKEN_KEY="arc_trooper_session";
const SETUP_KEY="arc_trooper_setup";
const REPORT_TYPES=["Mission","Entraînement","Formation","Incident","Autre"];
const TRAINING_TYPES=["Tir","Combat rapproché","Tactique","Médical","Pilotage","Démolition","Physique","Autre"];
const TABS=["accueil","effectif","entrainements","rapports","absences","unites","comptes","journal"];

const DB={units:[],members:[],absences:[],reports:[],log:[],accounts:[]};
let SESSION=null;     // {token, steam_id, kind, role, member_id, pseudo}
let TAB="accueil";
let _editId=null;

/* ---------- outils ---------- */
const $=id=>document.getElementById(id);
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function icons(){try{lucide.createIcons();}catch(e){}}
function today(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;}
function fdate(s){if(!s)return "-";const m=String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}/${m[2]}/${m[1].slice(2)}`:esc(s);}
function fdt(s){try{return new Date(s).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit"});}catch(e){return s;}}
function color(c){return /^#[0-9a-f]{3,8}$/i.test(c||"")?c:"#ff2a3d";}
let _toastT=null;
function toast(msg,type){const t=$("toast");t.textContent=msg;t.className="toast show "+(type||"");clearTimeout(_toastT);_toastT=setTimeout(()=>t.className="toast",3800);}
function openM(id){$(id).classList.add("show");setTimeout(()=>{const f=$(id).querySelector("input:not([type=checkbox]),select,textarea");if(f)try{f.focus();}catch(e){}},50);}
function closeM(id){$(id).classList.remove("show");}
function busy(btn,fn){if(btn.disabled)return;btn.disabled=true;Promise.resolve().then(fn).finally(()=>{btn.disabled=false;});}
function ask(title,msg,ok){
  return new Promise(res=>{
    $("askT").textContent=title;$("askM").textContent=msg;$("askOk").textContent=ok||"Supprimer";
    const fin=v=>{closeM("mAsk");$("askOk").onclick=$("askNo").onclick=null;res(v);};
    $("askOk").onclick=()=>fin(true);$("askNo").onclick=()=>fin(false);
    openM("mAsk");
  });
}
document.addEventListener("keydown",e=>{if(e.key==="Escape")document.querySelectorAll(".modal-bg.show").forEach(m=>m.classList.remove("show"));});
document.addEventListener("click",e=>{if(e.target.classList&&e.target.classList.contains("modal-bg")&&e.target.id!=="mAsk")e.target.classList.remove("show");});

/* ---------- droits ---------- */
const isAlpha=()=>!!SESSION&&SESSION.kind==="alpha";
const isAdmin=()=>isAlpha()&&SESSION.role==="admin";
const myId=()=>SESSION&&SESSION.member_id?Number(SESSION.member_id):null;
function applyRights(){
  document.querySelectorAll(".ed").forEach(el=>el.hidden=!isAlpha());
  document.querySelectorAll(".adm").forEach(el=>el.hidden=!isAdmin());
  document.querySelectorAll(".tp").forEach(el=>el.hidden=!myId());
}

/* ---------- base ---------- */
async function rpc(fn,args){
  const r=await fetch(SUPA_URL+"/rest/v1/rpc/"+fn,{method:"POST",headers:{apikey:SUPA_KEY,"Content-Type":"application/json"},body:JSON.stringify(args)});
  let d=null;try{d=await r.json();}catch(e){}
  if(!r.ok){
    const msg=(d&&d.message)||"Erreur "+r.status;
    if(d&&d.code==="28000"){forget();showGate("Ta session a expiré : reconnecte-toi avec Steam.");}
    throw new Error(msg);
  }
  return d;
}
const tk=()=>SESSION?SESSION.token:null;
async function loadAll(manual){
  if(!SESSION)return;
  try{
    const d=await rpc("tr_data",{p_token:tk()});
    Object.assign(DB,{units:d.units||[],members:d.members||[],absences:d.absences||[],reports:d.reports||[],log:d.log||[],accounts:d.accounts||[]});
    if(d.me)Object.assign(SESSION,d.me);
    if(manual)toast("Données actualisées","ok");
  }catch(e){if(SESSION)toast("Impossible de lire la base : "+e.message,"err");return;}
  renderWho();render();
}
async function write(table,op,id,data,label){
  if(!isAlpha()){toast("Réservé aux comptes Alpha.","err");throw new Error("Réservé aux comptes Alpha.");}
  return rpc("tr_write",{p_token:tk(),p_table:table,p_op:op,p_id:id||null,p_data:data||{},p_label:label||""});
}

/* ---------- donnees calculees ---------- */
const unitOf=id=>DB.units.find(u=>u.id===id);
const memberOf=id=>DB.members.find(m=>m.id===id);
const mName=m=>m?(m.matricule+(m.nom?" "+m.nom:"")):"Trooper supprimé";
function absNow(memberId){const t=today();return DB.absences.find(a=>a.member_id===memberId&&a.date_debut<=t&&a.date_fin>=t);}
function absState(a){const t=today();return a.date_fin<t?"passee":(a.date_debut>t?"avenir":"encours");}
const isTraining=r=>r.type==="Entraînement";
const presents=r=>Array.isArray(r.presents)?r.presents.map(Number):[];
const unitIds=r=>Array.isArray(r.unit_ids)?r.unit_ids.map(Number):[];

/* ---------- connexion Steam ---------- */
function forget(){SESSION=null;try{localStorage.removeItem(TOKEN_KEY);}catch(e){}}
function showGate(msg){
  document.body.classList.add("locked");
  $("gateMsg").innerHTML=msg?`<div class="gate-msg">${msg}</div>`:"";
  icons();
}
function unlock(){document.body.classList.remove("locked");$("gateMsg").innerHTML="";}
async function restoreSession(){
  let tok=null;try{tok=localStorage.getItem(TOKEN_KEY);}catch(e){}
  if(!tok)return;
  try{
    const me=await rpc("tr_me",{p_token:tok});
    if(me&&me.steam_id)SESSION={token:tok,...me};else forget();
  }catch(e){forget();}
}
async function steamLogin(){
  try{
    const r=await fetch(STEAM_FN+"?action=authurl&return="+encodeURIComponent(SITE_URL),{headers:{apikey:SUPA_KEY}});
    const d=await r.json();
    if(d&&d.ok&&d.url)location.href=d.url;else toast((d&&d.error)||"Connexion Steam indisponible.","err");
  }catch(e){toast("Connexion Steam indisponible.","err");}
}
function setupLogin(){
  const code=$("setupCode").value.trim(), pseudo=$("setupPseudo").value.trim();
  if(!code){toast("Entre le code de mise en route.","err");return;}
  try{sessionStorage.setItem(SETUP_KEY,JSON.stringify({code,pseudo}));}catch(e){}
  steamLogin();
}
async function steamReturn(){
  const q=new URLSearchParams(location.search);
  if(q.get("openid.mode")!=="id_res")return;
  const params={};q.forEach((v,k)=>{if(k.startsWith("openid."))params[k]=v;});
  history.replaceState(null,"",location.pathname+location.hash);
  let setup=null;try{setup=JSON.parse(sessionStorage.getItem(SETUP_KEY)||"null");sessionStorage.removeItem(SETUP_KEY);}catch(e){}
  const body={params};if(setup&&setup.code){body.setup_code=setup.code;body.pseudo=setup.pseudo||"";}
  try{
    const r=await fetch(STEAM_FN+"?action=verify",{method:"POST",headers:{apikey:SUPA_KEY,"Content-Type":"application/json"},body:JSON.stringify(body)});
    const d=await r.json();
    if(d&&d.ok&&d.token){
      SESSION={token:d.token,pseudo:d.pseudo,steam_id:d.steam_id,kind:d.kind,role:d.role,member_id:null};
      try{localStorage.setItem(TOKEN_KEY,d.token);}catch(e){}
      toast("Connecté : "+(d.pseudo||d.steam_id),"ok");
    }else{
      let msg=esc((d&&d.error)||"Connexion refusée.");
      if(d&&d.steam_id)msg+=`<br><br>Ton Steam ID : <code>${esc(d.steam_id)}</code><br>Envoie-le à un Alpha pour qu'il l'ajoute sur le site.`;
      showGate(msg);
    }
  }catch(e){showGate("Vérification Steam impossible. Réessaie.");}
}
async function logout(){
  if(SESSION){try{await rpc("tr_logout",{p_token:tk()});}catch(e){}}
  forget();showGate("Tu es déconnecté.");
}
function kindBadge(k){
  return k==="admin"?`<span class="badge-k admin">ADMIN</span>`:k==="alpha"?`<span class="badge-k alpha">ALPHA</span>`:`<span class="badge-k trooper">TROOPER</span>`;
}
function renderWho(){
  const w=$("who");
  if(!SESSION){w.innerHTML="";return;}
  w.innerHTML=`${kindBadge(isAdmin()?"admin":SESSION.kind)}<span class="me"><b>${esc(SESSION.pseudo||SESSION.steam_id)}</b></span>
    ${myId()?`<button class="btn ghost sm" onclick="openProfile(${myId()})" title="Mon profil"><i data-lucide="user"></i></button>`:""}
    <button class="btn ghost sm" onclick="logout()" title="Se déconnecter"><i data-lucide="log-out"></i></button>`;
  applyRights();icons();
}

/* ---------- navigation ---------- */
function go(t){
  if((t==="comptes"||t==="journal")&&!isAlpha())t="accueil";
  TAB=t;
  document.querySelectorAll(".tab").forEach(s=>s.hidden=s.dataset.tab!==t);
  document.querySelectorAll("#nav button").forEach(b=>b.classList.toggle("on",b.dataset.t===t));
  try{history.replaceState(null,"","#"+t);}catch(e){}
  render();window.scrollTo({top:0});
}
document.querySelectorAll("#nav button").forEach(b=>b.onclick=()=>go(b.dataset.t));

function render(){
  if(!SESSION)return;
  applyRights();
  renderPending();
  ({accueil:renderAccueil,effectif:renderEffectif,entrainements:renderTrainings,rapports:renderRapports,absences:renderAbsences,
    unites:renderUnites,comptes:renderComptes,journal:renderJournal}[TAB]||renderAccueil)();
  icons();
}

/* ---------- carre de regiment ---------- */
/* « 327th » devient 327 en grand et TH en petit, dans un carre de la couleur du regiment. */
function regBadge(u,big){
  if(!u)return `<span class="reg${big?" lg":""}"><b>?</b></span>`;
  const m=String(u.name).match(/^(\d+)\s*([a-z]*)$/i);
  const n=m?m[1]:String(u.name).slice(0,4), s=m?m[2].toUpperCase():"";
  return `<span class="reg${big?" lg":""}" style="--c:${color(u.color)}" title="${esc(u.name)}"><b>${esc(n)}</b>${s?`<small>${esc(s)}</small>`:""}</span>`;
}
function unitPill(u){return u?`<span class="pill" style="--c:${color(u.color)}">${esc(u.name)}</span>`:"";}

/* ---------- accueil ---------- */
function unitBand(){
  return DB.units.map(u=>{
    const n=DB.members.filter(m=>m.unit_id===u.id).length;
    const pct=Math.min(100,Math.round(n/Math.max(1,u.places)*100));
    return `<div class="u" style="--c:${color(u.color)}">${unitPill(u)}
      <span class="bar2"><i style="width:${pct}%"></i></span><small>${n}/${u.places}</small></div>`;
  }).join("");
}
function renderAccueil(){
  const me=myId()&&memberOf(myId());
  $("heroTxt").textContent=me?`Bienvenue ${mName(me)}. Effectif, entraînements, absences et rapports des ARC Troopers.`
    :`Bienvenue ${SESSION.pseudo||""}. Effectif, entraînements, absences et rapports des ARC Troopers.`;
  const n=DB.members.length, places=DB.units.reduce((s,u)=>s+(u.places||0),0);
  const abs=DB.members.filter(m=>absNow(m.id)).length;
  const done=DB.members.filter(m=>m.rapport==="Effectué").length;
  const disp=DB.members.filter(m=>m.rapport==="Dispensé").length;
  const med=DB.members.filter(m=>m.medaille).length;
  const trM=DB.reports.filter(r=>isTraining(r)&&r.statut==="Validé"&&String(r.date_rapport).slice(0,7)===today().slice(0,7)).length;
  const st=[
    ["Troopers",n,`${Math.max(0,places-n)} place${places-n>1?"s":""} libre${places-n>1?"s":""} sur ${places}`,"var(--ac)"],
    ["Absents aujourd'hui",abs,`${n-abs} présent${n-abs>1?"s":""}`,"var(--wr)"],
    ["Rapports effectués",`${done}/${Math.max(0,n-disp)}`,`${disp} dispensé${disp>1?"s":""}`,"var(--ok)"],
    ["Entraînements ce mois",trM,"validés","#4fb3ff"],
    ["Médailles Arc Trooper",med,"","var(--gd)"],
    ["En attente",DB.reports.filter(r=>r.statut==="En attente").length,"à valider par un Alpha","#b25cff"]
  ];
  $("stats").innerHTML=st.map(s=>`<div class="stat" style="--c:${s[3]}"><div class="k">${s[0]}</div><div class="v">${s[1]}</div><div class="s">${s[2]}</div></div>`).join("");
  $("homeBand").innerHTML=unitBand();
  const abL=DB.absences.filter(a=>absState(a)!=="passee").sort((a,b)=>a.date_debut.localeCompare(b.date_debut)).slice(0,6);
  $("homeAbs").innerHTML=abL.length?abL.map(absItem).join(""):`<div class="empty">Aucune absence en cours</div>`;
  const tr=DB.reports.filter(r=>isTraining(r)&&r.statut!=="Refusé").slice(0,5);
  $("homeTrain").innerHTML=tr.length?tr.map(r=>trItem(r,true)).join(""):`<div class="empty">Aucun entraînement pour l'instant</div>`;
}

/* ---------- effectif ---------- */
function rapTag(v){
  if(v==="Effectué")return `<span class="state s-ok">Effectué</span>`;
  if(v==="Dispensé")return `<span class="state s-dm">Dispensé</span>`;
  return `<span class="state s-bad">Non effectué</span>`;
}
function flong(s){
  const m=String(s||"").match(/^(\d{4})-(\d{2})-(\d{2})/);if(!m)return "-";
  return new Date(+m[1],+m[2]-1,+m[3]).toLocaleDateString("fr-FR",{day:"numeric",month:"short",year:"numeric"});
}
/* pastille du regiment (« 327TH »), facon grade */
function gPill(u){return u?`<span class="gpill" style="--c:${color(u.color)}">${esc(String(u.name).toUpperCase())}</span>`:`<span class="dm">-</span>`;}
/* petit carre du matricule : ses 2 derniers chiffres */
function mSq(m,u){
  const d=String(m.matricule||"").replace(/\/.*$/,"").replace(/\D/g,"");
  return `<span class="msq" style="--c:${u?color(u.color):"var(--ac)"}">${esc(d.slice(-2)||"?")}</span>`;
}
function rapChip(v){
  const cl=v==="Effectué"?"ok":v==="Dispensé"?"dm":"bad";
  return `<span class="chip ${cl}">${esc(v||"Non effectué")}</span>`;
}
function renderEffectif(){
  const sel=$("effUnit"),cur=sel.value, st=$("effStat").value;
  sel.innerHTML=`<option value="">Tous les régiments</option>`+DB.units.map(u=>`<option value="${u.id}"${String(u.id)===cur?" selected":""}>${esc(u.name)}</option>`).join("");
  /* places par regiment */
  $("effCaps").innerHTML=DB.units.map(u=>{
    const n=DB.members.filter(m=>m.unit_id===u.id).length, free=Math.max(0,u.places-n);
    return `<span class="cap">${gPill(u)}<b class="mono">${n} / ${u.places}</b>${free?`<small class="ok">${free} libre${free>1?"s":""}</small>`:`<small>complet</small>`}</span>`;
  }).join("");
  const q=$("effQ").value.trim().toLowerCase(), ed=isAlpha();
  const order=new Map(DB.units.map((u,i)=>[u.id,i]));
  const l=DB.members.filter(m=>{
    if(cur&&String(m.unit_id)!==cur)return false;
    const ab=!!absNow(m.id);
    if(st==="present"&&ab)return false; if(st==="absent"&&!ab)return false;
    return !q||[m.matricule,m.nom,m.discord,m.steam_id].some(v=>String(v||"").toLowerCase().includes(q));
  }).sort((a,b)=>(order.get(a.unit_id)??99)-(order.get(b.unit_id)??99)||String(a.matricule).localeCompare(String(b.matricule)));
  $("effBody").innerHTML=l.length?l.map(m=>{
    const u=unitOf(m.unit_id), ab=absNow(m.id);
    return `<tr${m.id===myId()?' class="me-row"':""}>
      <td data-l="Régiment">${gPill(u)}</td>
      <td data-l="Matricule"><span class="mat">${mSq(m,u)}<b class="mono">${esc(m.matricule)}</b></span></td>
      <td data-l="Nom"><a href="#" class="nm2" onclick="openProfile(${m.id});return false" title="Voir le profil">${esc(m.nom||"-")}</a></td>
      <td data-l="Arrivée" class="mono dm">${flong(m.arrivee)}</td>
      <td data-l="Rapport">${rapChip(m.rapport)}</td>
      <td data-l="Dispensé"><label class="disp" title="${ed?"Cocher / décocher la dispense de rapport":"Dispense de rapport"}"><input type="checkbox"${m.rapport==="Dispensé"?" checked":""}${ed?` onchange="toggleDispense(${m.id},this)"`:" disabled"}><span></span></label></td>
      <td data-l="Médaille">${m.medaille?`<span class="chip gd">★ Arc Trooper</span>`:`<span class="dm">-</span>`}</td>
      <td data-l="Blâmes"><span class="num${m.blames?" red":""}">${m.blames||0}</span></td>
      <td data-l="Statut">${ab?`<span class="dot wr" title="${esc(ab.motif||"")}">Absent · ${fdate(ab.date_fin)}</span>`:`<span class="dot ok">Présent</span>`}</td>
      <td data-l="Discord" class="dm">${esc(m.discord||"-")}</td>
      ${ed?`<td class="act"><button class="btn sm" onclick="openMember(${m.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delMember(${m.id})" title="Retirer"><i data-lucide="trash-2"></i></button></td>`:""}
    </tr>`;
  }).join(""):`<tr><td colspan="10"><div class="empty">Aucun trooper ne correspond</div></td></tr>`;
  $("effCount").textContent=l.length+" membre"+(l.length>1?"s":"");
}
/* case « Dispensé » : coche = rapport dispensé, decoche = non effectue */
async function toggleDispense(id,cb){
  const m=memberOf(id);if(!m||!isAlpha()){cb.checked=!cb.checked;return;}
  const v=cb.checked?"Dispensé":"Non effectué";
  cb.disabled=true;
  try{await write("tr_members","update",id,{rapport:v},mName(m)+" : rapport "+v.toLowerCase());m.rapport=v;toast(mName(m)+" : "+v,"ok");loadAll();}
  catch(e){cb.checked=!cb.checked;toast(e.message,"err");}
  finally{cb.disabled=false;}
}
function openMember(id,unitId){
  if(!isAlpha())return;
  if(!DB.units.length){toast("Crée d'abord une unité.","err");return;}
  const m=id?memberOf(id):null;_editId=m?m.id:null;
  closeM("mProf");
  $("mMemberT").textContent=m?"Modifier "+mName(m):"Ajouter un trooper";
  $("fUnit").innerHTML=DB.units.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join("");
  $("fUnit").value=String(m?m.unit_id:(unitId||$("effUnit").value||DB.units[0].id));
  $("fArr").value=m?(m.arrivee||""):today();
  $("fMat").value=m?m.matricule:"";$("fNom").value=m?m.nom:"";
  $("fRap").value=m?m.rapport:"Non effectué";$("fBl").value=m?m.blames:0;
  $("fDis").value=m?m.discord:"";$("fSteam").value=m?(m.steam_id||""):"";
  $("fMed").checked=!!(m&&m.medaille);$("fNote").value=m?(m.note||""):"";
  openM("mMember");
}
function steamDup(steam,exceptId){return steam&&DB.members.find(m=>m.steam_id===steam&&m.id!==exceptId);}
async function saveMember(){
  const d={unit_id:+$("fUnit").value,matricule:$("fMat").value.trim(),nom:$("fNom").value.trim(),arrivee:$("fArr").value||null,
    rapport:$("fRap").value,blames:Math.max(0,parseInt($("fBl").value,10)||0),medaille:$("fMed").checked,
    discord:$("fDis").value.trim(),steam_id:$("fSteam").value.trim(),note:$("fNote").value.trim()};
  if(!d.matricule){toast("Le matricule est obligatoire.","err");return;}
  if(d.steam_id&&!/^\d{17}$/.test(d.steam_id)){toast("Le Steam ID doit faire 17 chiffres (7656119…).","err");return;}
  const sd=steamDup(d.steam_id,_editId);if(sd){toast("Ce Steam ID est déjà sur la fiche de "+mName(sd)+".","err");return;}
  const dup=DB.members.find(m=>m.matricule===d.matricule&&m.id!==_editId);
  if(dup){toast("Le matricule "+d.matricule+" est déjà pris par "+mName(dup)+".","err");return;}
  const u=unitOf(d.unit_id),n=DB.members.filter(m=>m.unit_id===d.unit_id&&m.id!==_editId).length;
  if(u&&n>=u.places&&!await ask("Unité pleine",`${u.name} a déjà ${n}/${u.places} troopers. L'ajouter quand même ?`,"Ajouter"))return;
  try{
    await write("tr_members",_editId?"update":"insert",_editId,d,d.matricule+" "+d.nom);
    closeM("mMember");toast(_editId?"Trooper modifié":"Trooper ajouté","ok");loadAll();
  }catch(e){toast(e.message,"err");}
}
async function delMember(id){
  const m=memberOf(id);if(!m)return;
  if(!await ask("Retirer ce trooper ?",`${mName(m)} sera retiré de l'effectif, avec ses absences. Son compte Trooper ne marchera plus.`,"Retirer"))return;
  try{await write("tr_members","delete",id,{},mName(m));toast("Trooper retiré","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- profil ---------- */
function openProfile(id){
  const m=memberOf(id);if(!m){toast("Trooper introuvable.","err");return;}
  const u=unitOf(m.unit_id), mine=m.id===myId(), ab=absNow(m.id);
  const reps=DB.reports.filter(r=>r.member_id===m.id);
  const valid=reps.filter(r=>r.statut==="Validé"&&!isTraining(r)).length;
  const trs=DB.reports.filter(r=>isTraining(r)&&r.statut==="Validé"&&(presents(r).includes(m.id)||r.member_id===m.id));
  const abs=DB.absences.filter(a=>a.member_id===m.id);
  const seeSteam=isAlpha()||mine;
  const alphaAcc=isAlpha()&&m.steam_id&&DB.accounts.find(a=>a.steam_id===m.steam_id);
  let compte="";
  if(seeSteam)compte=alphaAcc?kindBadge(alphaAcc.role==="admin"?"admin":"alpha"):(m.steam_id?kindBadge("trooper")+" actif":`<span class="dm">Aucun compte (pas de Steam ID)</span>`);
  const kv=[
    ["Régiment",u?esc(u.name):"-"],["Matricule",esc(m.matricule)],["Arrivée",fdate(m.arrivee)],
    ["Rapport",rapTag(m.rapport)],["Blâmes",String(m.blames||0)],["Médaille",m.medaille?`<span class="medal">★ Arc Trooper</span>`:"-"],
    ["Discord",esc(m.discord||"-")],["Statut",ab?`<span class="state s-wr">Absent jusqu'au ${fdate(ab.date_fin)}</span>`:`<span class="state s-ok">Présent</span>`]
  ];
  if(seeSteam){kv.push(["Steam ID",m.steam_id?`<span class="mono">${esc(m.steam_id)}</span>`:"-"]);kv.push(["Compte",compte]);}
  kv.push(["Rapports validés",String(valid)],["Entraînements suivis",String(trs.length)],["Absences déclarées",String(abs.length)]);
  if(isAlpha()&&m.note)kv.push(["Note Alpha",esc(m.note)]);
  const last=DB.reports.filter(r=>r.member_id===m.id||(isTraining(r)&&presents(r).includes(m.id))).slice(0,5);
  $("profBody").innerHTML=`<div class="prof-h">${regBadge(u,true)}<div><h3>${esc(m.nom||m.matricule)}</h3><div class="dm mono">${esc(m.matricule)}${u?" · "+esc(u.name):""}${mine?" · c'est toi":""}</div></div></div>
    <div class="kv">${kv.map(k=>`<div><small>${k[0]}</small><b>${k[1]}</b></div>`).join("")}</div>
    <div class="panel"><div class="panel-h"><i data-lucide="file-text"></i>Derniers rapports et entraînements</div>
    <div class="list">${last.length?last.map(r=>isTraining(r)?trItem(r,true):repItem(r,true)).join(""):`<div class="empty">Rien pour l'instant</div>`}</div></div>`;
  $("profFoot").innerHTML=(mine?`<button class="btn" onclick="closeM('mProf');openAbsence()"><i data-lucide="calendar-plus"></i>Déclarer une absence</button>`:"")
    +(isAlpha()?`<button class="btn pri" onclick="openMember(${m.id})"><i data-lucide="pencil"></i>Modifier la fiche</button>`:"")
    +`<button class="btn ghost" onclick="closeM('mProf')">Fermer</button>`;
  openM("mProf");icons();
}

/* ---------- transmissions ---------- */
const TX_START="▮ DÉBUT DE TRANSMISSION ▮", TX_END="▮ FIN DE TRANSMISSION ▮";
function senderLine(){
  const m=myId()&&memberOf(myId()), u=m&&unitOf(m.unit_id);
  return m?mName(m)+(u?" · "+u.name:""):(SESSION.pseudo||"")+" · Alpha";
}
function txWrap(date,body,extra){
  return TX_START+"\nExpéditeur : "+senderLine()+"\nDate : "+fdate(date)+"\n"+(extra||"")+"\n"+body.trim()+"\n\n"+TX_END;
}
function txHtml(s){
  return String(s||"").split("\n").map(l=>{
    if(/^▮.*TRANSMISSION.*▮$/.test(l.trim()))return `<span class="tx-edge">${esc(l)}</span>`;
    if(/^(Expéditeur|Date|Entraînement|Unités présentes|Présents) : /.test(l))return `<span class="tx-meta">${esc(l)}</span>`;
    return esc(l)+"\n";
  }).join("").replace(/\n+$/,"");
}
function statTag(r){
  if(r.statut==="En attente")return `<span class="tag wr">En attente</span>`;
  if(r.statut==="Refusé")return `<span class="tag dm">Refusé</span>`;
  return `<span class="tag ok">Validé</span>`;
}
function coreText(body){
  return String(body||"").replace(TX_START,"").replace(TX_END,"")
    .replace(/^\s*(Expéditeur|Date|Entraînement|Unités présentes|Présents) : .*$/gm,"").trim();
}
function actButtons(r){
  if(!isAlpha())return "";
  const wait=r.statut==="En attente";
  return `<div class="act">`
    +(isAdmin()?`<label class="disp vchk" title="Admin : cocher pour valider, décocher pour remettre en attente"><input type="checkbox"${r.statut==="Validé"?" checked":""} onchange="toggleValid(${r.id},this)"><span></span><em>Validé</em></label>`:"")
    +(wait?`<button class="btn sm ok" onclick="busy(this,()=>judgeReport(${r.id},true))" title="Valider"><i data-lucide="check"></i>Valider</button><button class="btn sm del" onclick="busy(this,()=>judgeReport(${r.id},false))" title="Refuser"><i data-lucide="x"></i>Refuser</button>`:"")
    +`<button class="btn sm" onclick="openReport(${r.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delReport(${r.id})" title="Supprimer"><i data-lucide="trash-2"></i></button></div>`;
}
function byLine(r){
  const m=r.member_id?memberOf(r.member_id):null;
  return `${fdate(r.date_rapport)}${m?" · par "+esc(mName(m)):(r.auteur?" · par "+esc(r.auteur):"")}${r.valide_par&&r.statut!=="En attente"?" · "+(r.statut==="Refusé"?"refusé":"validé")+" par "+esc(r.valide_par):""}`;
}
function repItem(r,short){
  const wait=r.statut==="En attente";
  let body=r.contenu||"";
  if(short){const c=coreText(body);body=c.length>160?c.slice(0,160)+"…":c;}
  return `<div class="item${wait?" wait":""}"><div class="grow">
      <div class="t"><span class="tag">${esc(r.type)}</span> ${esc(r.titre)} ${statTag(r)}</div>
      <div class="m">${byLine(r)}${r.participants?" · avec "+esc(r.participants):""}</div>
      ${body?(short?`<div class="c">${esc(body)}</div>`:`<div class="tx">${txHtml(body)}</div>`):""}</div>${short?"":actButtons(r)}
  </div>`;
}
function renderPending(){
  const n=DB.reports.filter(r=>r.statut==="En attente").length, b=$("nbPending");
  b.textContent=n;b.hidden=!(isAlpha()&&n);
}

/* ---------- rapports ---------- */
function renderRapports(){
  const sel=$("repType"),cur=sel.value,st=$("repStat").value;
  sel.innerHTML=`<option value="">Tous les types</option>`+REPORT_TYPES.map(t=>`<option${t===cur?" selected":""}>${t}</option>`).join("");
  const q=$("repQ").value.trim().toLowerCase();
  const l=DB.reports.filter(r=>(!cur||r.type===cur)&&(!st||r.statut===st)&&(!q||[r.titre,r.contenu,r.participants,r.auteur,mName(memberOf(r.member_id))].some(v=>String(v||"").toLowerCase().includes(q))))
    .sort((a,b)=>(b.statut==="En attente")-(a.statut==="En attente"));
  $("repList").innerHTML=l.length?l.map(r=>isTraining(r)?trItem(r,false):repItem(r,false)).join(""):`<div class="empty">Aucun rapport</div>`;
  $("repCount").textContent=l.length+" rapport"+(l.length>1?"s":"");
}
function openSend(){
  $("sType").innerHTML=REPORT_TYPES.filter(t=>t!=="Entraînement").map(t=>`<option>${t}</option>`).join("");
  $("sTitre").value="";$("sPart").value="";$("sCont").value="";
  $("sHint").textContent=isAlpha()?"Ton rapport sera publié et validé directement.":"Ton rapport part en transmission vers le commandement. Il reste « en attente » jusqu'à sa validation par un Alpha. Pour un entraînement, utilise « Déclarer un entraînement ».";
  sendPreview();openM("mSend");
}
function sendPreview(){$("sPrev").innerHTML=txHtml(txWrap(today(),$("sCont").value||"…"));}
async function sendReport(){
  const titre=$("sTitre").value.trim(), cont=$("sCont").value.trim();
  if(titre.length<3){toast("Donne un titre au rapport.","err");return;}
  if(cont.length<10){toast("Le message est trop court (10 caractères minimum).","err");return;}
  try{
    const d=await rpc("tr_submit_report",{p_token:tk(),p_type:$("sType").value,p_titre:titre,p_participants:$("sPart").value.trim(),p_contenu:cont});
    if(isAlpha()&&d&&d.id)await rpc("tr_judge_report",{p_token:tk(),p_id:d.id,p_ok:true});
    closeM("mSend");toast(isAlpha()?"Rapport publié":"Transmission envoyée. Elle attend la validation d'un Alpha.","ok");loadAll();
  }catch(e){toast(e.message,"err");}
}
async function judgeReport(id,ok){
  const r=DB.reports.find(x=>x.id===id);if(!r)return;
  try{
    await rpc("tr_judge_report",{p_token:tk(),p_id:id,p_ok:ok});
    const n=ok&&isTraining(r)&&r.compte_rapport?presents(r).length:0;
    toast(ok?("Validé"+(n?` · ${n} trooper${n>1?"s":""} passé${n>1?"s":""} en rapport effectué`:"")):"Refusé","ok");loadAll();
  }catch(e){toast(e.message,"err");}
}
async function toggleValid(id,cb){
  const r=DB.reports.find(x=>x.id===id);
  if(!r||!isAdmin()){cb.checked=!cb.checked;return;}
  cb.disabled=true;
  try{
    if(cb.checked)await judgeReport(id,true);
    else{await write("tr_reports","update",id,{statut:"En attente",valide_par:""},r.titre+" : remis en attente");toast("Remis en attente","ok");loadAll();}
  }catch(e){cb.checked=!cb.checked;toast(e.message,"err");}
  finally{cb.disabled=false;}
}
function openReport(id){
  if(!isAlpha())return;
  const r=DB.reports.find(x=>x.id===id);if(!r)return;_editId=r.id;
  $("rDate").value=r.date_rapport;
  $("rType").innerHTML=REPORT_TYPES.map(t=>`<option${r.type===t?" selected":""}>${t}</option>`).join("");
  $("rTitre").value=r.titre;$("rPart").value=r.participants||"";$("rCont").value=r.contenu||"";
  openM("mRep");
}
async function saveReport(){
  const d={date_rapport:$("rDate").value||today(),type:$("rType").value,titre:$("rTitre").value.trim(),participants:$("rPart").value.trim(),contenu:$("rCont").value.trim()};
  if(!d.titre){toast("Donne un titre.","err");return;}
  try{await write("tr_reports","update",_editId,d,d.titre);closeM("mRep");toast("Rapport modifié","ok");loadAll();}catch(e){toast(e.message,"err");}
}
async function delReport(id){
  const r=DB.reports.find(x=>x.id===id);if(!r)return;
  if(!await ask("Supprimer ?",`« ${r.titre} » du ${fdate(r.date_rapport)}.`))return;
  try{await write("tr_reports","delete",id,{},r.titre);toast("Supprimé","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- entrainements ---------- */
function trItem(r,short){
  const wait=r.statut==="En attente", ps=presents(r);
  const us=unitIds(r).map(unitOf).filter(Boolean);
  const names=ps.map(memberOf).filter(Boolean).map(mName);
  const c=coreText(r.contenu);
  return `<div class="item${wait?" wait":""}"><div class="grow">
      <div class="t"><span class="tag">${esc(r.training_type||"Entraînement")}</span> ${esc(r.titre)} ${statTag(r)}</div>
      <div class="m">${byLine(r)} · ${ps.length} présent${ps.length>1?"s":""}${r.compte_rapport?" · compte comme rapport":""}</div>
      ${us.length?`<div class="m"><span class="unit-tags">${us.map(unitPill).join("")}</span></div>`:""}
      ${short?"":`${names.length?`<div class="m">Présents : ${esc(names.join(", "))}</div>`:""}${c?`<div class="tx">${txHtml(r.contenu)}</div>`:""}`}
    </div>${short?"":actButtons(r)}
  </div>`;
}
function renderTrainings(){
  const ts=$("trType"),ct=ts.value,us=$("trUnit"),cu=us.value;
  ts.innerHTML=`<option value="">Tous les types</option>`+TRAINING_TYPES.map(t=>`<option${t===ct?" selected":""}>${t}</option>`).join("");
  us.innerHTML=`<option value="">Toutes les unités</option>`+DB.units.map(u=>`<option value="${u.id}"${String(u.id)===cu?" selected":""}>${esc(u.name)}</option>`).join("");
  const l=DB.reports.filter(r=>isTraining(r)&&(!ct||r.training_type===ct)&&(!cu||unitIds(r).includes(+cu)))
    .sort((a,b)=>(b.statut==="En attente")-(a.statut==="En attente"));
  $("trList").innerHTML=l.length?l.map(r=>trItem(r,false)).join(""):`<div class="empty">Aucun entraînement</div>`;
  $("trCount").textContent=l.length+" entraînement"+(l.length>1?"s":"");
}
function openTraining(){
  $("tDate").value=today();$("tDate").max=today();
  $("tType").innerHTML=TRAINING_TYPES.map(t=>`<option>${t}</option>`).join("");
  $("tCont").value="";$("tCompte").checked=true;
  const me=myId()&&memberOf(myId());
  $("tUnits").innerHTML=DB.units.map(u=>`<label><input type="checkbox" value="${u.id}" onchange="trUnitToggle(this)"${me&&me.unit_id===u.id?" checked":""}>${unitPill(u)}</label>`).join("");
  trMembers(me?[me.id]:[]);
  $("tHint").textContent=isAlpha()?"Enregistré et validé directement.":"L'entraînement attend la validation d'un Alpha avant de compter.";
  openM("mTrain");
}
function checkedUnits(){return [...$("tUnits").querySelectorAll("input:checked")].map(i=>+i.value);}
function checkedMembers(){return [...$("tMems").querySelectorAll("input:checked")].map(i=>+i.value);}
function trMembers(keep){
  const ids=checkedUnits(), sel=new Set(keep);
  $("tMems").innerHTML=ids.length?ids.map(uid=>{
    const u=unitOf(uid), ms=DB.members.filter(m=>m.unit_id===uid);
    return `<div class="grp">${esc(u?u.name:"")}</div>`+(ms.length?ms.map(m=>`<label><input type="checkbox" value="${m.id}" onchange="trCount()"${sel.has(m.id)?" checked":""}>${esc(mName(m))}</label>`).join(""):`<span class="dm">Aucun trooper</span>`);
  }).join(""):`<span class="dm">Coche d'abord les unités présentes.</span>`;
  trCount();
}
function trUnitToggle(cb){
  const keep=checkedMembers();
  if(cb.checked)DB.members.filter(m=>m.unit_id===+cb.value).forEach(m=>keep.push(m.id));
  trMembers(keep);
}
function trCount(){const n=checkedMembers().length;$("tNb").textContent=`(${n} coché${n>1?"s":""})`;}
async function saveTraining(){
  const units=checkedUnits(), pres=checkedMembers(), type=$("tType").value, date=$("tDate").value||today();
  if(!units.length){toast("Coche au moins une unité présente.","err");return;}
  if(!pres.length){toast("Coche au moins un trooper présent.","err");return;}
  let cont=$("tCont").value.trim();
  if(cont.length<10)cont=(cont?cont+"\n":"")+"Entraînement "+type.toLowerCase()+" effectué.";
  const names=pres.map(memberOf).filter(Boolean).map(mName).join(", ");
  try{
    const d=await rpc("tr_submit_report",{p_token:tk(),p_type:"Entraînement",p_titre:"Entraînement "+type+" du "+fdate(date),
      p_participants:names.slice(0,300),p_contenu:cont,p_date:date,p_training_type:type,p_unit_ids:units,p_presents:pres,p_compte:$("tCompte").checked});
    if(isAlpha()&&d&&d.id)await rpc("tr_judge_report",{p_token:tk(),p_id:d.id,p_ok:true});
    closeM("mTrain");toast(isAlpha()?"Entraînement enregistré et validé":"Entraînement envoyé : en attente de validation","ok");loadAll();
  }catch(e){toast(e.message,"err");}
}

/* ---------- absences ---------- */
function absItem(a){
  const m=memberOf(a.member_id),s=absState(a),u=m&&unitOf(m.unit_id);
  const tag=s==="encours"?`<span class="tag wr">En cours</span>`:s==="avenir"?`<span class="tag">À venir</span>`:`<span class="tag dm">Terminée</span>`;
  return `<div class="item"><div class="grow">
      <div class="t">${u?`<span class="pill" style="--c:${color(u.color)};font-size:.72rem;margin-right:.4rem">${esc(u.name)}</span>`:""}${esc(mName(m))} ${tag}</div>
      <div class="m">Du ${fdate(a.date_debut)} au ${fdate(a.date_fin)}${a.motif?" · "+esc(a.motif):""}</div></div>
    ${isAlpha()?`<div class="act"><button class="btn sm" onclick="openAbsence(${a.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delAbsence(${a.id})" title="Supprimer"><i data-lucide="trash-2"></i></button></div>`:""}
  </div>`;
}
function renderAbsences(){
  const w=$("absWhen").value;
  let l=DB.absences.slice();
  if(w==="actives")l=l.filter(a=>absState(a)!=="passee").sort((a,b)=>a.date_debut.localeCompare(b.date_debut));
  else if(w==="passees")l=l.filter(a=>absState(a)==="passee");
  $("absList").innerHTML=l.length?l.map(absItem).join(""):`<div class="empty">Aucune absence</div>`;
  $("absCount").textContent=l.length+" absence"+(l.length>1?"s":"");
}
function memberOptions(sel){
  return DB.units.map(u=>{
    const ms=DB.members.filter(m=>m.unit_id===u.id);
    return ms.length?`<optgroup label="${esc(u.name)}">`+ms.map(m=>`<option value="${m.id}"${m.id===sel?" selected":""}>${esc(mName(m))}</option>`).join("")+`</optgroup>`:"";
  }).join("");
}
function openAbsence(id){
  if(!isAlpha()&&!myId()){toast("Ton compte n'est lié à aucun trooper.","err");return;}
  const a=id&&isAlpha()?DB.absences.find(x=>x.id===id):null;_editId=a?a.id:null;
  $("mAbsT").textContent=a?"Modifier l'absence":"Déclarer une absence";
  $("aMemF").hidden=!isAlpha();
  if(isAlpha())$("aMem").innerHTML=memberOptions(a?a.member_id:myId());
  $("aDeb").value=a?a.date_debut:today();$("aFin").value=a?a.date_fin:today();$("aMot").value=a?a.motif:"";
  openM("mAbs");
}
async function saveAbsence(){
  const deb=$("aDeb").value, fin=$("aFin").value, mot=$("aMot").value.trim();
  if(!deb||!fin){toast("Choisis les deux dates.","err");return;}
  if(fin<deb){toast("La date de fin est avant la date de début.","err");return;}
  try{
    if(isAlpha()){
      const d={member_id:+$("aMem").value,date_debut:deb,date_fin:fin,motif:mot};
      if(!d.member_id){toast("Choisis le trooper.","err");return;}
      await write("tr_absences",_editId?"update":"insert",_editId,d,mName(memberOf(d.member_id))+" "+fdate(deb)+"-"+fdate(fin));
    }else{
      await rpc("tr_submit_absence",{p_token:tk(),p_debut:deb,p_fin:fin,p_motif:mot});
    }
    closeM("mAbs");toast(_editId?"Absence modifiée":"Absence enregistrée","ok");loadAll();
  }catch(e){toast(e.message,"err");}
}
async function delAbsence(id){
  const a=DB.absences.find(x=>x.id===id);if(!a)return;
  if(!await ask("Supprimer cette absence ?",`${mName(memberOf(a.member_id))}, du ${fdate(a.date_debut)} au ${fdate(a.date_fin)}.`))return;
  try{await write("tr_absences","delete",id,{},mName(memberOf(a.member_id)));toast("Absence supprimée","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- unites ---------- */
function renderUnites(){
  const ed=isAlpha();
  $("unitBody").innerHTML=DB.units.length?DB.units.map(u=>{
    const ms=DB.members.filter(m=>m.unit_id===u.id);
    return `<tr><td data-l="Unité"><div class="ident">${regBadge(u)}${unitPill(u)}</div></td>
      <td data-l="Places" class="mono">${u.places}</td>
      <td data-l="Occupées" class="mono">${ms.length}</td>
      <td data-l="Médailles" class="mono">${ms.filter(m=>m.medaille).length}</td>
      <td data-l="Absents" class="mono">${ms.filter(m=>absNow(m.id)).length}</td>
      ${ed?`<td class="act"><button class="btn sm" onclick="openUnit(${u.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delUnit(${u.id})" title="Supprimer"><i data-lucide="trash-2"></i></button></td>`:""}</tr>`;
  }).join(""):`<tr><td colspan="6"><div class="empty">Aucune unité</div></td></tr>`;
}
function openUnit(id){
  if(!isAlpha())return;
  const u=id?unitOf(id):null;_editId=u?u.id:null;
  $("mUnitT").textContent=u?"Modifier "+u.name:"Nouvelle unité";
  $("uName").value=u?u.name:"";$("uPlaces").value=u?u.places:3;$("uColor").value=u?color(u.color):"#ff2a3d";
  $("uSort").value=u?u.sort:(DB.units.reduce((s,x)=>Math.max(s,x.sort||0),0)+1);
  openM("mUnit");
}
async function saveUnit(){
  const d={name:$("uName").value.trim(),places:Math.min(30,Math.max(1,parseInt($("uPlaces").value,10)||3)),color:$("uColor").value,sort:parseInt($("uSort").value,10)||0};
  if(!d.name){toast("Donne un nom à l'unité.","err");return;}
  if(DB.units.some(u=>u.name.toLowerCase()===d.name.toLowerCase()&&u.id!==_editId)){toast("Cette unité existe déjà.","err");return;}
  try{await write("tr_units",_editId?"update":"insert",_editId,d,d.name);closeM("mUnit");toast(_editId?"Unité modifiée":"Unité créée","ok");loadAll();}
  catch(e){toast(e.message,"err");}
}
async function delUnit(id){
  const u=unitOf(id);if(!u)return;
  const n=DB.members.filter(m=>m.unit_id===id).length;
  if(!await ask(`Supprimer l'unité ${u.name} ?`,n?`Ses ${n} trooper${n>1?"s":""} seront aussi retiré${n>1?"s":""} de l'effectif, avec leurs absences.`:"L'unité est vide."))return;
  try{await write("tr_units","delete",id,{},u.name);toast("Unité supprimée","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- comptes (Alpha) ---------- */
function renderComptes(){
  if(!isAlpha())return;
  const adm=isAdmin();
  $("acctAlpha").innerHTML=DB.accounts.length?DB.accounts.map(a=>`<tr>
      <td data-l="Pseudo"><b>${esc(a.pseudo||"-")}</b>${a.steam_id===SESSION.steam_id?` <span class="dm">(toi)</span>`:""}</td>
      <td data-l="Steam ID" class="mono">${esc(a.steam_id)}</td>
      <td data-l="Rôle">${kindBadge(a.role==="admin"?"admin":"alpha")}</td>
      <td data-l="Depuis" class="mono">${fdate(a.created_at)}</td>
      ${adm?`<td class="act"><button class="btn sm" onclick="openAcct('${esc(a.steam_id)}')" title="Modifier"><i data-lucide="pencil"></i></button>${a.steam_id!==SESSION.steam_id?`<button class="btn sm del" onclick="delAcct('${esc(a.steam_id)}')" title="Supprimer"><i data-lucide="trash-2"></i></button>`:""}</td>`:""}
    </tr>`).join(""):`<tr><td colspan="5"><div class="empty">Aucun compte Alpha</div></td></tr>`;
  let html="";
  DB.units.forEach(u=>{
    DB.members.filter(m=>m.unit_id===u.id).forEach(m=>{
      const ok=/^\d{17}$/.test(m.steam_id||"");
      html+=`<tr>
        <td data-l="Trooper"><div class="ident">${regBadge(u)}<div class="nm" onclick="openProfile(${m.id})"><b>${esc(m.nom||"-")}</b><div class="mono dm">${esc(m.matricule)}</div></div></div></td>
        <td data-l="Steam ID"><div class="acct-in"><input type="text" id="st_${m.id}" value="${esc(m.steam_id||"")}" placeholder="7656119…" maxlength="17" inputmode="numeric" autocomplete="off"
          onkeydown="if(event.key==='Enter')saveSteam(${m.id},this)"><button class="btn sm" onclick="busy(this,()=>saveSteam(${m.id},this))" title="Enregistrer"><i data-lucide="save"></i></button>${ok?`<button class="btn sm del" onclick="delSteam(${m.id})" title="Supprimer le compte"><i data-lucide="trash-2"></i></button>`:""}</div></td>
        <td data-l="Accès">${ok?kindBadge("trooper")+` <span class="dm">actif</span>`:`<span class="dm">Pas de compte</span>`}</td>
      </tr>`;
    });
  });
  $("acctTroop").innerHTML=html||`<tr><td colspan="3"><div class="empty">Aucun trooper</div></td></tr>`;
}
async function saveSteam(id){
  const m=memberOf(id);if(!m)return;
  const v=$("st_"+id).value.trim();
  if(v&&!/^\d{17}$/.test(v)){toast("Le Steam ID doit faire 17 chiffres (7656119…).","err");return;}
  if((m.steam_id||"")===v){toast("Rien n'a changé.","");return;}
  const sd=steamDup(v,id);if(sd){toast("Ce Steam ID est déjà sur la fiche de "+mName(sd)+".","err");return;}
  try{await write("tr_members","update",id,{steam_id:v},mName(m)+" : Steam ID");toast(v?"Compte Trooper activé pour "+mName(m):"Compte Trooper retiré","ok");loadAll();}
  catch(e){toast(e.message,"err");}
}
async function delSteam(id){
  const m=memberOf(id);if(!m)return;
  if(!await ask("Supprimer ce compte Trooper ?",`${mName(m)} ne pourra plus se connecter au site. Il reste dans l'effectif.`))return;
  try{await write("tr_members","update",id,{steam_id:""},mName(m)+" : compte supprimé");toast("Compte Trooper supprimé","ok");loadAll();}
  catch(e){toast(e.message,"err");}
}
function openAcct(steam){
  if(!isAdmin())return;
  const a=steam?DB.accounts.find(x=>x.steam_id===steam):null;
  $("mAcctT").textContent=a?"Modifier le compte Alpha":"Ajouter un compte Alpha";
  $("cSteam").value=a?a.steam_id:"";$("cSteam").disabled=!!a;
  $("cPseudo").value=a?(a.pseudo||""):"";$("cRole").value=a?a.role:"alpha";
  openM("mAcct");
}
async function saveAcct(){
  const steam=$("cSteam").value.trim(), pseudo=$("cPseudo").value.trim(), role=$("cRole").value;
  if(!/^\d{17}$/.test(steam)){toast("Le Steam ID doit faire 17 chiffres (7656119…).","err");return;}
  if(!pseudo){toast("Donne un pseudo.","err");return;}
  try{await rpc("tr_admin_account",{p_token:tk(),p_op:"save",p_steam_id:steam,p_pseudo:pseudo,p_role:role});closeM("mAcct");toast("Compte Alpha enregistré","ok");loadAll();}
  catch(e){toast(e.message,"err");}
}
async function delAcct(steam){
  const a=DB.accounts.find(x=>x.steam_id===steam);if(!a)return;
  if(!await ask("Supprimer ce compte Alpha ?",`${a.pseudo||a.steam_id} ne pourra plus modifier le site.`))return;
  try{await rpc("tr_admin_account",{p_token:tk(),p_op:"delete",p_steam_id:steam});toast("Compte supprimé","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- journal ---------- */
function renderJournal(){
  $("logList").innerHTML=DB.log.length?DB.log.map(l=>`<div class="item"><div class="grow"><div class="t">${esc(l.action)}</div><div class="m">${fdt(l.at)} · ${esc(l.pseudo)}</div></div></div>`).join("")
    :`<div class="empty">Aucune modification pour l'instant</div>`;
}

/* ---------- particules (fond espace) ---------- */
(function particles(){
  const cv=document.getElementById("fx");if(!cv||!cv.getContext)return;
  if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const ctx=cv.getContext("2d");let W=0,H=0,P=[];
  function size(){
    const dpr=Math.min(2,window.devicePixelRatio||1);
    W=innerWidth;H=innerHeight;cv.width=W*dpr;cv.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
    const n=Math.round(Math.min(110,W*H/16000));
    P=Array.from({length:n},()=>({x:Math.random()*W,y:Math.random()*H,r:Math.random()*1.6+.3,
      vx:(Math.random()-.5)*.12,vy:-(Math.random()*.25+.04),a:Math.random()*.6+.2,red:Math.random()<.45,t:Math.random()*6.28}));
  }
  function frame(){
    ctx.clearRect(0,0,W,H);
    for(const p of P){
      p.x+=p.vx;p.y+=p.vy;p.t+=.02;
      if(p.y<-5){p.y=H+5;p.x=Math.random()*W;} if(p.x<-5)p.x=W+5; if(p.x>W+5)p.x=-5;
      const al=p.a*(.65+.35*Math.sin(p.t));
      ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,6.283);
      ctx.fillStyle=p.red?`rgba(255,70,90,${al})`:`rgba(255,235,238,${al*.8})`;
      ctx.shadowColor=p.red?"rgba(255,42,61,.9)":"rgba(255,255,255,.6)";ctx.shadowBlur=p.r*6;
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  addEventListener("resize",size);size();requestAnimationFrame(frame);
})();

/* ---------- demarrage ---------- */
(async function start(){
  icons();
  await steamReturn();
  if(!SESSION)await restoreSession();
  if(!SESSION){if(!$("gateMsg").innerHTML)showGate("");return;}
  unlock();
  const h=location.hash.slice(1);
  TAB=TABS.includes(h)?h:"accueil";
  document.querySelectorAll(".tab").forEach(s=>s.hidden=s.dataset.tab!==TAB);
  document.querySelectorAll("#nav button").forEach(b=>b.classList.toggle("on",b.dataset.t===TAB));
  await loadAll();
  if(SESSION)go(TAB);
  setInterval(()=>{if(SESSION&&!document.hidden&&!document.querySelector(".modal-bg.show"))loadAll();},60000);
})();
