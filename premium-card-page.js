"use strict";
(()=>{
const $=id=>document.getElementById(id),base=window.NILI_API_BASE||(["127.0.0.1","localhost"].includes(location.hostname)?"http://127.0.0.1:3000":"https://api.niliskitchen.com");
let authorized=false;
const token=()=>sessionStorage.getItem("niliAdminSession")||"";
function deny(){authorized=false;rev++;resetCard();results=[];renderResults();$("pcWorkspace").hidden=true;$("pcSessionStatus").hidden=false;$("pcSessionStatus").textContent="Admin oturumu gerekli. Admin panelinden giriş yapın."; }
let rev=0,offset=0,query="",results=[],selected="",pending=false;
const language=()=>$("pcLanguage").value;
const status=t=>{$("pcStatus").textContent=t;};
function resetCard(){selected="";$("pcShell").classList.remove("is-readable");$("pcShell").replaceChildren();let p=document.createElement("p");p.className="pc-empty";p.textContent="Önizleme için bir tarif seç.";$("pcShell").append(p);for(const id of ["pcFit","pcRead","pcPrint"])$(id).disabled=true;}
async function post(path,body){if(!authorized||!token()){deny();throw new Error("Admin oturumu gerekli.");}const res=await fetch(base+"/admin/premium-card"+path,{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+token()},body:JSON.stringify(body)});if(res.status===401){deny();throw new Error("Admin oturumu gerekli.");}const data=await res.json();if(!res.ok)throw new Error(data.error||"Tarif yüklenemedi.");return data;}
function renderResults(){
 $("pcResults").replaceChildren();
 for(const r of results){const b=document.createElement("button");b.type="button";b.setAttribute("aria-pressed",String(r.id===selected));let img=document.createElement("img");try{const u=new URL(r.image||r.mediaUrl||"",base+"/");if(["http:","https:"].includes(u.protocol)&&r.image)img.src=u.href;}catch{}img.alt="";b.append(img);const t=document.createElement("span");t.textContent=r.title||"";const meta=document.createElement("small");meta.textContent=[r.country,r.category].filter(Boolean).join(" · ");t.append(meta);b.append(t);b.onclick=()=>openCard(r);$("pcResults").append(b);}
}
async function search(reset=true){
 const token=++rev;pending=true;if(reset){query=$("pcQuery").value.trim();offset=0;results=[];resetCard();renderResults();}
 $("pcMore").disabled=true;status("Tarifler aranıyor…");
 try{const data=await post("/ebook-selection/search",{query,lang:language(),offset,limit:30,storedOnly:true});if(token!==rev)return;const rows=data.recipes||[];offset+=rows.length;results=[...new Map([...results,...rows].map(r=>[r.id,r])).values()];renderResults();$("pcMore").hidden=!data.meta?.hasMore;status(results.length?results.length+" tarif · Bir tarif seç.":"Tarif bulunamadı.");}
 catch(e){if(token===rev)status(e.message);}finally{if(token===rev){pending=false;$("pcMore").disabled=false;}}
}
async function openCard(r){
 const token=++rev;pending=false;$("pcMore").disabled=false;resetCard();selected=r.id;renderResults();status("Premium kart hazırlanıyor…");
 try{const data=await post("/ebook-selection/detail",{id:r.id,lang:language(),storedOnly:true});if(token!==rev)return;
 if(!data.recipe||data.recipe.id!==r.id)throw new Error("Tarif kimliği doğrulanamadı.");
 $("pcShell").innerHTML=NiliPremiumCard.render(data.recipe,{lang:language(),base:base+"/"});
 for(const id of ["pcFit","pcRead","pcPrint"])$(id).disabled=false;
 status("Premium kart hazır. PDF olarak kaydedebilir veya yazdırabilirsin.");
 }catch(e){if(token===rev){resetCard();renderResults();status(e.message);}}
}
$("pcSearch").addEventListener("submit",e=>{e.preventDefault();search();});
$("pcMore").onclick=()=>{if(!pending)search(false);};
$("pcLanguage").onchange=()=>{if(query)search();else{++rev;resetCard();}};
$("pcFit").onclick=()=>$("pcShell").classList.remove("is-readable");$("pcRead").onclick=()=>$("pcShell").classList.add("is-readable");
$("pcPrint").onclick=async()=>{const images=[...$("pcShell").querySelectorAll("img")];const loaded=await Promise.allSettled(images.map(img=>img.decode()));if(!images.some(img=>img.classList.contains("pc-food"))||loaded.some(r=>r.status==="rejected")){status("Fotoğraf veya logo yüklenemedi. PDF üretimi durduruldu.");return;}if(document.fonts)await document.fonts.ready;if(!$("pcPrint").disabled)window.print();};
const params=new URLSearchParams(location.search),lang=params.get("lang"),initial=params.get("q");
if([...$("pcLanguage").options].some(o=>o.value===lang))$("pcLanguage").value=lang;

async function init(){
 if(!token()){deny();return;}
 try{const r=await fetch(base+"/admin/session",{headers:{Authorization:"Bearer "+token()}});if(!r.ok){deny();return;}authorized=true;$("pcSessionStatus").hidden=true;$("pcWorkspace").hidden=false;if(initial){$("pcQuery").value=initial;search();}}
 catch{deny();}
}
init();
})();
