// Read-only, fail-closed enrichment from the current professional master.
import fs from "node:fs";
export const CALORIE_HEADERS=["Porsiyon Başına Kalori","Porsiyon Kalorisi","Kalori (porsiyon)","Porsiyon Başına kcal","Calories per serving","kcal per serving"];
const str=v=>String(v??"").trim();
const norm=v=>str(v).toLowerCase().replace(/ı/g,"i").normalize("NFD").replace(/\p{M}/gu,"");
const present=v=>str(v)!==""&&!/^(?:—|-|yok|n\/a|bilinmiyor)$/i.test(str(v));
export function servingCalories(v){
 const m=str(v).match(/^(\d+(?:[.,]\d+)?)\s*(?:kcal)?$/i);
 return m&&Number(m[1].replace(",","."))>=0?Number(m[1].replace(",",".")):"";
}
function unique(rows){
 const out=new Map();
 for(const r of rows){const id=str(r["Recipe ID"]);if(!/^NK-\d{6}$/.test(id))continue;out.set(id,out.has(id)?null:r);}
 return out;
}
export function masterIndex(xlsx,workbook){
 const byName=name=>{
  const sheet=workbook.Sheets[name];
  return unique(sheet?xlsx.utils.sheet_to_json(sheet,{range:2,defval:"",raw:false}):[]);
 };
 // Transfer identity and contents are taken from the fixed published-export layout.
 const sheet=workbook.Sheets["Sisteme Aktarım"];
 const grid=sheet?xlsx.utils.sheet_to_json(sheet,{range:2,header:1,defval:"",raw:false}):[];
 const transfer=new Map();
 if(str(grid[0]?.[0])==="Recipe ID")for(const r of grid.slice(1)){
  const id=str(r[0]);if(/^NK-\d{6}$/.test(id))transfer.set(id,transfer.has(id)?null:r);
 }
 return {main:byName("Tarifler"),extra:byName("Ek İçerikler"),qc:byName("Kalite Kontrol"),transfer};
}
export function matchingMasterRow(raw,index,source){
 if(raw.status!=="approved"||raw.publishEnabled===false||raw.deleted||raw.archived)return null;
 const id=str(raw.importRecipeId),key=str(raw.id||raw.systemKey);
 const main=index.main.get(id),extra=index.extra.get(id),qc=index.qc.get(id),tr=index.transfer.get(id);
 if(!key||!main||!extra||!qc||!tr||str(tr[1])!==key||norm(tr[14])!=="evet")return null;
 const content=v=>str(v).replace(/\r\n/g,"\n");
 if(!source.name||!source.ingredients||!source.steps||content(tr[2])!==content(source.name)||content(tr[8])!==content(source.ingredients)||content(tr[9])!==content(source.steps))return null;
 return {main,extra,qc,decision:norm(qc["Editör Kararı"])};
}
export function enrichApprovedCard(raw,index,source){
 const match=matchingMasterRow(raw,index,source);
 if(!match||!["onay","onayli","onaylandi","approved"].includes(match.decision))return raw;
 const {main,extra}=match;
 const out={...raw};
 const fields={difficulty:main["Zorluk"],allergens:main["Alerjen"]||main["Alerjenler"],servingSuggestion:extra["Servis Önerisi"],sourceUrl:main["Kaynak URL"],verificationSource:extra["Doğrulama Kaynağı"]};
 for(const [k,v] of Object.entries(fields)){
  if((k==="sourceUrl"||k==="verificationSource")&&(present(raw.sourceUrl)||present(raw.verificationSource)))continue;
  if(!present(raw[k])&&present(v))out[k]=v;
 }
 if(!present(raw.caloriesPerServing)&&!present(raw.kcalPerServing)){
  const values=[...new Set([main,extra].flatMap(r=>CALORIE_HEADERS.map(h=>servingCalories(r[h])).filter(v=>v!=="")))];
  if(values.length===1)out.caloriesPerServing=values[0];
 }
 return out;
}
export function createCardMetadataResolver({xlsx,file,source}){
 let cache;
 return raw=>{
  try{
   const st=fs.statSync(file),key=[st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join(":");
   if(cache?.key!==key){
    const workbook=xlsx.readFile(file,{sheets:["Sisteme Aktarım","Tarifler","Ek İçerikler","Kalite Kontrol"],cellDates:false});
    const index=masterIndex(xlsx,workbook);cache={key,index};
   }
   return enrichApprovedCard(raw,cache.index,source(raw));
  }catch{return raw;}
 };
}
