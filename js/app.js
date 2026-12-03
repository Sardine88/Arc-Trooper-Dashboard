/* ============================================================
   ARC TROOPER DASHBOARD
   ------------------------------------------------------------
   Lecture : tout le monde, directement dans la base Supabase.
   Ecriture : seulement apres une connexion Steam d'un Steam ID
   autorise. Le serveur (fonction steam-login) verifie Steam et
   donne un jeton de session ; la base (fonction tr_write) refuse
   toute modification sans jeton valide.
   ============================================================ */
const SUPA_URL="https://fqmetvmsecearasbemjs.supabase.co";
const SUPA_KEY="sb_publishable_zIZW7JWDz6wlfTxM82o8yQ_P4fsXHuC";   // cle publique (lecture)
const STEAM_FN=SUPA_URL+"/functions/v1/steam-login";
const SITE_URL="https://sardine88.github.io/Arc-Trooper-Dashboard/";
const TOKEN_KEY="arc_trooper_session";
const REPORT_TYPES=["Mission","Entraînement","Formation","Incident","Autre"];

const DB={units:[],members:[],absences:[],reports:[],log:[]};
let SESSION=null;     // {token, pseudo, steam_id, expires_at}
let TAB="accueil";
let _editId=null;     // element en cours de modification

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
function openM(id){$(id).classList.add("show");setTimeout(()=>{const f=$(id).querySelector("input,select,textarea");if(f)try{f.focus();}catch(e){}},50);}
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

/* ---------- base ---------- */
async function rest(path){
  const r=await fetch(SUPA_URL+"/rest/v1/"+path,{headers:{apikey:SUPA_KEY}});
  if(!r.ok)throw new Error("Lecture impossible ("+r.status+")");
  return r.json();
}
async function rpc(fn,args){
  const r=await fetch(SUPA_URL+"/rest/v1/rpc/"+fn,{method:"POST",headers:{apikey:SUPA_KEY,"Content-Type":"application/json"},body:JSON.stringify(args)});
  let d=null;try{d=await r.json();}catch(e){}
  if(!r.ok){
    const msg=(d&&d.message)||"Erreur "+r.status;
    if(d&&d.code==="28000")forget();
    throw new Error(msg);
  }
  return d;
}
async function loadAll(manual){
  try{
    const [u,m,a,r,l]=await Promise.all([
      rest("tr_units?select=*&order=sort,name"),
      rest("tr_members?select=*&order=id"),
      rest("tr_absences?select=*&order=date_debut.desc"),
      rest("tr_reports?select=*&order=date_rapport.desc,id.desc"),
      rest("tr_log?select=*&order=at.desc&limit=150")
    ]);
    Object.assign(DB,{units:u,members:m,absences:a,reports:r,log:l});
    if(manual)toast("Données actualisées","ok");
  }catch(e){toast("Impossible de lire la base : "+e.message,"err");}
  render();
}
/* une ecriture = la fonction tr_write de la base, avec le jeton */
async function write(table,op,id,data,label){
  if(!SESSION){toast("Connecte-toi avec Steam pour modifier.","err");throw new Error("hors session");}
  return rpc("tr_write",{p_token:SESSION.token,p_table:table,p_op:op,p_id:id||null,p_data:data||{},p_label:label||""});
}

/* ---------- donnees calculees ---------- */
const unitOf=id=>DB.units.find(u=>u.id===id);
const memberOf=id=>DB.members.find(m=>m.id===id);
const mName=m=>m?(m.matricule+(m.nom?" "+m.nom:"")):"Trooper supprimé";
function absNow(memberId){const t=today();return DB.absences.find(a=>a.member_id===memberId&&a.date_debut<=t&&a.date_fin>=t);}
function absState(a){const t=today();return a.date_fin<t?"passee":(a.date_debut>t?"avenir":"encours");}

/* ---------- session Steam ---------- */
function forget(){SESSION=null;try{localStorage.removeItem(TOKEN_KEY);}catch(e){}renderWho();render();}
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
async function steamReturn(){
  const q=new URLSearchParams(location.search);
  if(q.get("openid.mode")!=="id_res")return;
  const params={};q.forEach((v,k)=>{if(k.startsWith("openid."))params[k]=v;});
  history.replaceState(null,"",location.pathname+location.hash);
  try{
    const r=await fetch(STEAM_FN+"?action=verify",{method:"POST",headers:{apikey:SUPA_KEY,"Content-Type":"application/json"},body:JSON.stringify({params})});
    const d=await r.json();
    if(d&&d.ok&&d.token){
      SESSION={token:d.token,pseudo:d.pseudo,steam_id:d.steam_id,expires_at:d.expires_at};
      try{localStorage.setItem(TOKEN_KEY,d.token);}catch(e){}
      toast("Connecté : "+(d.pseudo||d.steam_id),"ok");
    }else{
      toast((d&&d.error)||"Connexion refusée.","err");
      if(d&&d.steam_id)setTimeout(()=>alert("Ton Steam ID est : "+d.steam_id+"\n\nIl n'est pas dans la liste des comptes autorisés à modifier. Envoie-le au responsable du site pour être ajouté."),300);
    }
  }catch(e){toast("Vérification Steam impossible.","err");}
}
async function logout(){
  if(SESSION){try{await rpc("tr_logout",{p_token:SESSION.token});}catch(e){}}
  forget();toast("Déconnecté","ok");
}
function renderWho(){
  const w=$("who");
  if(SESSION){
    w.innerHTML=`<span class="me">Connecté : <b>${esc(SESSION.pseudo||SESSION.steam_id)}</b></span>
      <button class="btn ghost sm" onclick="logout()" title="Se déconnecter"><i data-lucide="log-out"></i></button>`;
  }else{
    w.innerHTML=`<button class="btn steam" onclick="steamLogin()" title="Réservé aux comptes autorisés"><i data-lucide="log-in"></i>Connexion Steam</button>`;
  }
  document.querySelectorAll(".ed").forEach(el=>el.hidden=!SESSION);
  icons();
}

/* ---------- navigation ---------- */
function go(t){
  TAB=t;
  document.querySelectorAll(".tab").forEach(s=>s.hidden=s.dataset.tab!==t);
  document.querySelectorAll("#nav button").forEach(b=>b.classList.toggle("on",b.dataset.t===t));
  try{history.replaceState(null,"","#"+t);}catch(e){}
  render();window.scrollTo({top:0});
}
document.querySelectorAll("#nav button").forEach(b=>b.onclick=()=>go(b.dataset.t));

function render(){
  document.querySelectorAll(".ed").forEach(el=>el.hidden=!SESSION);
  ({accueil:renderAccueil,effectif:renderEffectif,absences:renderAbsences,rapports:renderRapports,unites:renderUnites,journal:renderJournal}[TAB]||renderAccueil)();
  icons();
}

/* ---------- accueil ---------- */
function unitBand(){
  return DB.units.map(u=>{
    const n=DB.members.filter(m=>m.unit_id===u.id).length;
    const pct=Math.min(100,Math.round(n/Math.max(1,u.places)*100));
    return `<div class="u" style="--c:${color(u.color)}"><span class="pill" style="--c:${color(u.color)}">${esc(u.name)}</span>
      <span class="bar2"><i style="width:${pct}%"></i></span><small>${n}/${u.places}</small></div>`;
  }).join("");
}
function renderAccueil(){
  const n=DB.members.length, places=DB.units.reduce((s,u)=>s+(u.places||0),0);
  const abs=DB.members.filter(m=>absNow(m.id)).length;
  const done=DB.members.filter(m=>m.rapport==="Effectué").length;
  const disp=DB.members.filter(m=>m.rapport==="Dispensé").length;
  const med=DB.members.filter(m=>m.medaille).length;
  const bl=DB.members.reduce((s,m)=>s+(m.blames||0),0);
  const st=[
    ["Troopers",n,`${Math.max(0,places-n)} place${places-n>1?"s":""} libre${places-n>1?"s":""} sur ${places}`,"var(--ac)"],
    ["Absents aujourd'hui",abs,`${n-abs} présent${n-abs>1?"s":""}`,"var(--wr)"],
    ["Rapports effectués",`${done}/${Math.max(0,n-disp)}`,`${disp} dispensé${disp>1?"s":""}`,"var(--ok)"],
    ["Médailles Arc Trooper",med,"","var(--gd)"],
    ["Blâmes",bl,"au total","var(--rd)"],
    ["Unités",DB.units.length,"","#b25cff"]
  ];
  $("stats").innerHTML=st.map(s=>`<div class="stat" style="--c:${s[3]}"><div class="k">${s[0]}</div><div class="v">${s[1]}</div><div class="s">${s[2]}</div></div>`).join("");
  $("homeBand").innerHTML=unitBand();
  const abL=DB.absences.filter(a=>absState(a)!=="passee").sort((a,b)=>a.date_debut.localeCompare(b.date_debut)).slice(0,6);
  $("homeAbs").innerHTML=abL.length?abL.map(absItem).join(""):`<div class="empty">Aucune absence en cours</div>`;
  const rp=DB.reports.slice(0,5);
  $("homeRep").innerHTML=rp.length?rp.map(r=>repItem(r,true)).join(""):`<div class="empty">Aucun rapport pour l'instant</div>`;
}

/* ---------- effectif ---------- */
function rapTag(v){
  if(v==="Effectué")return `<span class="state s-ok">Effectué</span>`;
  if(v==="Dispensé")return `<span class="state s-dm">Dispensé</span>`;
  return `<span class="state s-bad">Non effectué</span>`;
}
function renderEffectif(){
  const sel=$("effUnit"),cur=sel.value;
  sel.innerHTML=`<option value="">Toutes les unités</option>`+DB.units.map(u=>`<option value="${u.id}"${String(u.id)===cur?" selected":""}>${esc(u.name)}</option>`).join("");
  $("effBand").innerHTML=unitBand();
  const q=$("effQ").value.trim().toLowerCase(), showFree=$("effFree").checked;
  const ed=!!SESSION, cols=ed?8:7;
  let html="",count=0;
  DB.units.filter(u=>!cur||String(u.id)===cur).forEach(u=>{
    const c=color(u.color);
    let ms=DB.members.filter(m=>m.unit_id===u.id);
    const total=ms.length;
    if(q)ms=ms.filter(m=>[m.matricule,m.nom,m.discord,m.steam_id,m.note].some(v=>String(v||"").toLowerCase().includes(q)));
    if(q&&!ms.length)return;
    count+=ms.length;
    html+=`<tr class="unit-row" style="--c:${c}"><td colspan="${cols}"><span class="pill" style="--c:${c}">${esc(u.name)}</span>
      <span class="dm mono" style="margin-left:.6rem">${total}/${u.places}</span></td></tr>`;
    ms.forEach(m=>{
      const ab=absNow(m.id);
      const court=String(m.matricule).replace(/\D/g,"").slice(-2)||"?";
      html+=`<tr>
        <td data-l="Trooper"><div class="ident"><span class="avatar" style="--c:${c}">${esc(court)}</span><div><b>${esc(m.nom||"-")}</b><div class="mono dm">${esc(m.matricule)}</div></div></div></td>
        <td data-l="Arrivée" class="mono">${fdate(m.arrivee)}</td>
        <td data-l="Absence">${ab?`<span class="state s-wr" title="${esc(ab.motif||"")}">Absent jusqu'au ${fdate(ab.date_fin)}</span>`:`<span class="state s-ok">Présent</span>`}</td>
        <td data-l="Rapport">${rapTag(m.rapport)}</td>
        <td data-l="Blâmes"><span class="blame${m.blames?"":" z"}">${m.blames||0}</span></td>
        <td data-l="Médaille">${m.medaille?`<span class="medal">★ Oui</span>`:`<span class="dm">-</span>`}</td>
        <td data-l="Discord & SteamID"><div>${esc(m.discord||"-")}</div>${m.steam_id?`<div class="mono dm" style="font-size:.75rem">${esc(m.steam_id)}</div>`:""}</td>
        ${ed?`<td class="act"><button class="btn sm" onclick="openMember(${m.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delMember(${m.id})" title="Retirer"><i data-lucide="trash-2"></i></button></td>`:""}
      </tr>`;
    });
    if(showFree&&!q){
      for(let i=total;i<u.places;i++)html+=`<tr class="free"><td colspan="${cols}">Place libre${ed?` · <a href="#" onclick="openMember(null,${u.id});return false">ajouter un trooper ici</a>`:""}</td></tr>`;
    }
  });
  $("effBody").innerHTML=html||`<tr><td colspan="${cols}"><div class="empty">${DB.units.length?"Aucun trooper ne correspond":"Aucune unité : crée d'abord une unité"}</div></td></tr>`;
  $("effCount").textContent=count+" trooper"+(count>1?"s":"");
}
function openMember(id,unitId){
  if(!SESSION)return;
  if(!DB.units.length){toast("Crée d'abord une unité.","err");return;}
  const m=id?memberOf(id):null;_editId=m?m.id:null;
  $("mMemberT").textContent=m?"Modifier "+mName(m):"Ajouter un trooper";
  $("fUnit").innerHTML=DB.units.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join("");
  $("fUnit").value=String(m?m.unit_id:(unitId||$("effUnit").value||DB.units[0].id));
  $("fArr").value=m?(m.arrivee||""):today();
  $("fMat").value=m?m.matricule:"";$("fNom").value=m?m.nom:"";
  $("fRap").value=m?m.rapport:"Non effectué";$("fBl").value=m?m.blames:0;
  $("fDis").value=m?m.discord:"";$("fSteam").value=m?m.steam_id:"";
  $("fMed").checked=!!(m&&m.medaille);$("fNote").value=m?m.note:"";
  openM("mMember");
}
async function saveMember(){
  const d={unit_id:+$("fUnit").value,matricule:$("fMat").value.trim(),nom:$("fNom").value.trim(),arrivee:$("fArr").value||null,
    rapport:$("fRap").value,blames:Math.max(0,parseInt($("fBl").value,10)||0),medaille:$("fMed").checked,
    discord:$("fDis").value.trim(),steam_id:$("fSteam").value.trim(),note:$("fNote").value.trim()};
  if(!d.matricule){toast("Le matricule est obligatoire.","err");return;}
  if(d.steam_id&&!/^\d{17}$/.test(d.steam_id)){toast("Le SteamID doit faire 17 chiffres (7656119…).","err");return;}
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
  if(!await ask("Retirer ce trooper ?",`${mName(m)} sera retiré de l'effectif, avec ses absences.`,"Retirer"))return;
  try{await write("tr_members","delete",id,{},mName(m));toast("Trooper retiré","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- absences ---------- */
function absItem(a){
  const m=memberOf(a.member_id),s=absState(a),u=m&&unitOf(m.unit_id);
  const tag=s==="encours"?`<span class="tag wr">En cours</span>`:s==="avenir"?`<span class="tag">À venir</span>`:`<span class="tag dm">Terminée</span>`;
  return `<div class="item"><div class="grow">
      <div class="t">${u?`<span class="pill" style="--c:${color(u.color)};font-size:.72rem;margin-right:.4rem">${esc(u.name)}</span>`:""}${esc(mName(m))} ${tag}</div>
      <div class="m">Du ${fdate(a.date_debut)} au ${fdate(a.date_fin)}${a.motif?" · "+esc(a.motif):""}</div></div>
    ${SESSION?`<div class="act"><button class="btn sm" onclick="openAbsence(${a.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delAbsence(${a.id})" title="Supprimer"><i data-lucide="trash-2"></i></button></div>`:""}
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
function memberOptions(sel,withNone){
  return (withNone?`<option value="">-</option>`:"")+DB.units.map(u=>{
    const ms=DB.members.filter(m=>m.unit_id===u.id);
    return ms.length?`<optgroup label="${esc(u.name)}">`+ms.map(m=>`<option value="${m.id}"${m.id===sel?" selected":""}>${esc(mName(m))}</option>`).join("")+`</optgroup>`:"";
  }).join("");
}
function openAbsence(id){
  if(!SESSION)return;
  if(!DB.members.length){toast("Aucun trooper dans l'effectif.","err");return;}
  const a=id?DB.absences.find(x=>x.id===id):null;_editId=a?a.id:null;
  $("mAbsT").textContent=a?"Modifier l'absence":"Déclarer une absence";
  $("aMem").innerHTML=memberOptions(a?a.member_id:null);
  $("aDeb").value=a?a.date_debut:today();$("aFin").value=a?a.date_fin:today();$("aMot").value=a?a.motif:"";
  openM("mAbs");
}
async function saveAbsence(){
  const d={member_id:+$("aMem").value,date_debut:$("aDeb").value,date_fin:$("aFin").value,motif:$("aMot").value.trim()};
  if(!d.member_id||!d.date_debut||!d.date_fin){toast("Choisis le trooper et les deux dates.","err");return;}
  if(d.date_fin<d.date_debut){toast("La date de fin est avant la date de début.","err");return;}
  try{
    await write("tr_absences",_editId?"update":"insert",_editId,d,mName(memberOf(d.member_id))+" "+fdate(d.date_debut)+"-"+fdate(d.date_fin));
    closeM("mAbs");toast(_editId?"Absence modifiée":"Absence enregistrée","ok");loadAll();
  }catch(e){toast(e.message,"err");}
}
async function delAbsence(id){
  const a=DB.absences.find(x=>x.id===id);if(!a)return;
  if(!await ask("Supprimer cette absence ?",`${mName(memberOf(a.member_id))}, du ${fdate(a.date_debut)} au ${fdate(a.date_fin)}.`))return;
  try{await write("tr_absences","delete",id,{},mName(memberOf(a.member_id)));toast("Absence supprimée","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- rapports ---------- */
function repItem(r,short){
  const m=r.member_id?memberOf(r.member_id):null;
  const txt=short&&r.contenu.length>160?r.contenu.slice(0,160)+"…":r.contenu;
  return `<div class="item"><div class="grow">
      <div class="t"><span class="tag">${esc(r.type)}</span> ${esc(r.titre)}</div>
      <div class="m">${fdate(r.date_rapport)}${m?" · par "+esc(mName(m)):(r.auteur?" · par "+esc(r.auteur):"")}${r.participants?" · avec "+esc(r.participants):""}</div>
      ${txt?`<div class="c">${esc(txt)}</div>`:""}</div>
    ${SESSION&&!short?`<div class="act"><button class="btn sm" onclick="openReport(${r.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delReport(${r.id})" title="Supprimer"><i data-lucide="trash-2"></i></button></div>`:""}
  </div>`;
}
function renderRapports(){
  const sel=$("repType"),cur=sel.value;
  sel.innerHTML=`<option value="">Tous les types</option>`+REPORT_TYPES.map(t=>`<option${t===cur?" selected":""}>${t}</option>`).join("");
  const q=$("repQ").value.trim().toLowerCase();
  const l=DB.reports.filter(r=>(!cur||r.type===cur)&&(!q||[r.titre,r.contenu,r.participants,r.auteur,mName(memberOf(r.member_id))].some(v=>String(v||"").toLowerCase().includes(q))));
  $("repList").innerHTML=l.length?l.map(r=>repItem(r,false)).join(""):`<div class="empty">Aucun rapport</div>`;
  $("repCount").textContent=l.length+" rapport"+(l.length>1?"s":"");
}
function openReport(id){
  if(!SESSION)return;
  const r=id?DB.reports.find(x=>x.id===id):null;_editId=r?r.id:null;
  $("mRepT").textContent=r?"Modifier le rapport":"Nouveau rapport";
  $("rDate").value=r?r.date_rapport:today();
  $("rType").innerHTML=REPORT_TYPES.map(t=>`<option${r&&r.type===t?" selected":""}>${t}</option>`).join("");
  $("rTitre").value=r?r.titre:"";$("rPart").value=r?r.participants:"";$("rCont").value=r?r.contenu:"";
  $("rMem").innerHTML=memberOptions(r?r.member_id:null,true);
  $("rMarkL").hidden=!!r;$("rMark").checked=true;
  openM("mRep");
}
async function saveReport(){
  const mid=$("rMem").value?+$("rMem").value:null;
  const d={date_rapport:$("rDate").value||today(),type:$("rType").value,titre:$("rTitre").value.trim(),member_id:mid,
    auteur:mid?mName(memberOf(mid)):(SESSION&&SESSION.pseudo)||"",participants:$("rPart").value.trim(),contenu:$("rCont").value.trim()};
  if(!d.titre){toast("Donne un titre au rapport.","err");return;}
  const isNew=!_editId;
  try{
    await write("tr_reports",isNew?"insert":"update",_editId,d,d.titre);
    if(isNew&&mid&&$("rMark").checked){
      const m=memberOf(mid);
      if(m&&m.rapport!=="Effectué")await write("tr_members","update",mid,{rapport:"Effectué"},mName(m)+" : rapport effectué");
    }
    closeM("mRep");toast(isNew?"Rapport publié":"Rapport modifié","ok");loadAll();
  }catch(e){toast(e.message,"err");}
}
async function delReport(id){
  const r=DB.reports.find(x=>x.id===id);if(!r)return;
  if(!await ask("Supprimer ce rapport ?",`« ${r.titre} » du ${fdate(r.date_rapport)}.`))return;
  try{await write("tr_reports","delete",id,{},r.titre);toast("Rapport supprimé","ok");loadAll();}catch(e){toast(e.message,"err");}
}

/* ---------- unites ---------- */
function renderUnites(){
  const ed=!!SESSION;
  $("unitBody").innerHTML=DB.units.length?DB.units.map(u=>{
    const ms=DB.members.filter(m=>m.unit_id===u.id);
    return `<tr><td data-l="Unité"><span class="pill" style="--c:${color(u.color)}">${esc(u.name)}</span></td>
      <td data-l="Places" class="mono">${u.places}</td>
      <td data-l="Occupées" class="mono">${ms.length}</td>
      <td data-l="Médailles" class="mono">${ms.filter(m=>m.medaille).length}</td>
      <td data-l="Absents" class="mono">${ms.filter(m=>absNow(m.id)).length}</td>
      ${ed?`<td class="act"><button class="btn sm" onclick="openUnit(${u.id})" title="Modifier"><i data-lucide="pencil"></i></button><button class="btn sm del" onclick="delUnit(${u.id})" title="Supprimer"><i data-lucide="trash-2"></i></button></td>`:""}</tr>`;
  }).join(""):`<tr><td colspan="6"><div class="empty">Aucune unité</div></td></tr>`;
}
function openUnit(id){
  if(!SESSION)return;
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

/* ---------- journal ---------- */
function renderJournal(){
  $("logList").innerHTML=DB.log.length?DB.log.map(l=>`<div class="item"><div class="grow"><div class="t">${esc(l.action)}</div><div class="m">${fdt(l.at)} · ${esc(l.pseudo)}</div></div></div>`).join("")
    :`<div class="empty">Aucune modification pour l'instant</div>`;
}

/* ---------- demarrage ---------- */
(async function start(){
  const h=location.hash.slice(1);
  TAB=["accueil","effectif","absences","rapports","unites","journal"].includes(h)?h:"accueil";
  document.querySelectorAll(".tab").forEach(s=>s.hidden=s.dataset.tab!==TAB);
  document.querySelectorAll("#nav button").forEach(b=>b.classList.toggle("on",b.dataset.t===TAB));
  renderWho();
  await steamReturn();
  if(!SESSION)await restoreSession();
  renderWho();
  await loadAll();
  setInterval(()=>{if(!document.hidden&&!document.querySelector(".modal-bg.show"))loadAll();},60000);
})();
