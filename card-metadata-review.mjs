// Admin-only explicit review of missing existing catalogue metadata.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {masterIndex,matchingMasterRow,CALORIE_HEADERS,servingCalories} from "./standard-card-metadata.mjs";
const str=v=>String(v??"").trim();
const present=v=>str(v)!==""&&!/^(?:—|-|yok|n\/a|bilinmiyor)$/i.test(str(v));
const fields=["difficulty","allergens","servingSuggestion","caloriesPerServing","source"];
const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const existing=(r,key)=>key==="caloriesPerServing"?[r.caloriesPerServing,r.kcalPerServing].some(present):key==="source"?[r.sourceUrl,r.verificationSource].some(present):present(r[key]);
const usable=v=>present(v)&&str(v).length<=4000;
const published=r=>r.status==="approved"&&r.publishEnabled!==false&&!r.deleted&&!r.archived;
function options(raw,match,safeUrl){
 const {main,extra}=match;
 const result={};
 const put=(key,value,property=key)=>{if(!existing(raw,key)&&usable(value))result[key]={value,property};};
 put("difficulty",main["Zorluk"]);
 put("allergens",main["Alerjen"]||main["Alerjenler"]);
 put("servingSuggestion",extra["Servis Önerisi"]);
 const calories=[...new Set([main,extra].flatMap(r=>CALORIE_HEADERS.map(h=>servingCalories(r[h])).filter(v=>v!=="")))];
 if(calories.length===1)put("caloriesPerServing",calories[0]);
 const url=safeUrl(main["Kaynak URL"]);
 const verification=extra["Doğrulama Kaynağı"];
 if(url)put("source",url,"sourceUrl");
 else if(usable(verification)){
  const link=/^https?:\/\//i.test(str(verification));
  if(link)put("source",safeUrl(verification),"sourceUrl");
  else if(!/:\/\//.test(str(verification)))put("source",str(verification),"verificationSource");
 }
 return result;
}
export function scanReview(recipes,index,source,safeUrl){
 const counts={total:0,eligible:0,blocked:0,alreadyApproved:0,noRecordedValues:0,missing:Object.fromEntries(fields.map(k=>[k,0]))};
 const candidates=[];
 const ids=new Map(),keys=new Map();
 for(const r of recipes){
  const id=str(r.importRecipeId),key=str(r.id||r.systemKey);
  ids.set(id,(ids.get(id)||0)+1);keys.set(key,(keys.get(key)||0)+1);
 }
 for(const raw of recipes){
  if(!published(raw))continue;
  counts.total++;
  const missing=fields.filter(k=>!existing(raw,k));for(const k of missing)counts.missing[k]++;
  if(!missing.length)continue;
  const id=str(raw.importRecipeId),key=str(raw.id||raw.systemKey);
  const src=source(raw),match=matchingMasterRow(raw,index,src);
  if(!match||ids.get(id)!==1||keys.get(key)!==1){counts.blocked++;continue;}
  if(["onay","onayli","onaylandi","approved"].includes(match.decision)){counts.alreadyApproved++;continue;}
  if(!["bekliyor","pending","editor onayi bekliyor"].includes(match.decision)){counts.blocked++;continue;}
  const available=options(raw,match,safeUrl);
  if(!Object.keys(available).length){counts.noRecordedValues++;continue;}
  counts.eligible++;
  const revision=digest({id,key,src,available,missing,decision:match.decision});
  candidates.push({id,key,title:src.name,available,missing,revision});
 }
 candidates.sort((a,b)=>a.id.localeCompare(b.id));
 return {counts,candidates};
}
export function applyReview(recipes,scan,items,now){
 if(!Array.isArray(items)||items.length<1||items.length>50)throw Error("1–50 tarif seçin.");
 const lookup=new Map(scan.candidates.map(c=>[c.id,c])),used=new Set(),updates=new Map();
 let count=0;
 for(const item of items){
  const c=lookup.get(item?.id);
  if(!c||c.revision!==item.revision||used.has(c.id)||!Array.isArray(item.fields)||!item.fields.length||item.fields.length>fields.length||new Set(item.fields).size!==item.fields.length||item.fields.some(k=>!Object.hasOwn(c.available,k)))throw Error("Bilgiler değişti veya seçim geçersiz. Listeyi yenileyin.");
  used.add(c.id);
  const selected=item.fields.map(k=>c.available[k]);
  updates.set(c.key,{id:c.id,revision:c.revision,selected});count+=selected.length;
 }
 const result=recipes.map(r=>{
  const u=updates.get(str(r.id||r.systemKey));if(!u)return r;
  const next={...r,cardMetadataReview:{...(r.cardMetadataReview||{})}};
  for(const {property,value} of u.selected){
   next[property]=value;
   next.cardMetadataReview[property]={approvedAt:now,source:"professional-master",recipeId:u.id,revision:u.revision};
  }
  return next;
 });
 return {recipes:result,recipesUpdated:updates.size,fieldsUpdated:count};
}
export function mountCardMetadataReview(app,{requireAdmin,readRecipes,writeRecipes,xlsx,file,source,safeUrl}){
 let cache;
 const fileKey=()=>{const st=fs.statSync(file);return [st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join(":");};
 const readIndex=()=>{
  const key=fileKey();
  if(cache?.key!==key){
   const workbook=xlsx.readFile(file,{sheets:["Sisteme Aktarım","Tarifler","Ek İçerikler","Kalite Kontrol"],cellDates:false});
   if(fileKey()!==key)throw Error("Workbook changed during read");
   cache={key,index:masterIndex(xlsx,workbook)};
  }
  return cache.index;
 };
 app.get("/admin/card-metadata-review",requireAdmin,(req,res)=>{
  try{
   const s=scanReview(readRecipes(),readIndex(),source,safeUrl);
   const q=str(req.query.q).toLocaleLowerCase("tr").slice(0,120);
   const rows=s.candidates.filter(c=>!q||c.id.toLowerCase().includes(q)||c.title.toLocaleLowerCase("tr").includes(q));
   const page=Math.min(Math.max(1,Math.floor(Number(req.query.page)||1)),Math.max(1,Math.ceil(rows.length/25)));
   res.set("Cache-Control","no-store");
   return res.json({success:true,counts:s.counts,page,pages:Math.max(1,Math.ceil(rows.length/25)),filtered:rows.length,rows:rows.slice((page-1)*25,page*25).map(({key,...r})=>r)});
  }catch(err){return res.status(409).json({success:false,error:"Ana Excel veya katalog okunamadı."});}
 });
 app.post("/admin/card-metadata-review/approve",requireAdmin,(req,res)=>{
  try{
   const recipes=readRecipes();
   const scan=scanReview(recipes,readIndex(),source,safeUrl);
   const applied=applyReview(recipes,scan,req.body?.items,new Date().toISOString());
   if(fileKey()!==cache.key)throw Error("Workbook changed before approval");
   writeRecipes(applied.recipes,{reason:"card-metadata-review"});
   return res.json({success:true,recipesUpdated:applied.recipesUpdated,fieldsUpdated:applied.fieldsUpdated});
  }catch(err){return res.status(409).json({success:false,error:"Onay tamamlanamadı. Listeyi yenileyin ve kayıtları kontrol edin."});}
 });
}
