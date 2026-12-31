import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {buildStandardCard,sourceText,validLang,CARD_LABELS,STANDARD_CARD_VERSION,semanticRevision,fullRevision,translationRevision,canonicalPilotTranslation,checkedPilotTranslation} from "./standard-recipe-card.mjs";

const filenameOK=/^(?:\d{3}-[a-z]{2}|(?:resume|numbering)-NK-\d{6}-[a-z]{2})\.html$/;
function fail(res,status,error){return res.status(status).json({success:false,error});}
export function mountStandardCardPilotReview(app,{requireAdmin,dir,readRecipes,mapRecipe,resolvePhoto,resolveFlag,assetBase,resolveMetadata=raw=>raw,writeRecipes,validate}){
 const report=()=>{
  if(!fs.existsSync(dir)||fs.realpathSync(dir)!==path.resolve(dir))throw Error("Pilot report unavailable");
  const r=JSON.parse(fs.readFileSync(path.join(dir,"report.json"),"utf8"));
  if(r.planned!==100||!Array.isArray(r.results)||r.results.length!==100||r.success!==100)throw Error("Pilot not complete");
  const cards=r.results.filter(x=>x.status==="ready"&&/^NK-\d{6}$/.test(x.id)&&validLang(x.lang)&&filenameOK.test(x.filename));
  if(cards.length!==100||new Set(cards.map(c=>c.id+":"+c.lang)).size!==100)throw Error("Pilot report invalid");
  if(new Set(cards.map(c=>c.id)).size!==10||new Set(cards.map(c=>c.filename)).size!==100)throw Error("Pilot recipe or filename count invalid");
  for(const id of new Set(cards.map(c=>c.id)))if(cards.filter(c=>c.id===id).length!==Object.keys(CARD_LABELS).length)throw Error("Pilot languages incomplete");
  return {cards,cost:Number(r.estimatedUsd)||0};
 };
 const readSaved=c=>{
  const file=path.join(dir,c.filename.replace(".html",".json"));
  if(fs.realpathSync(file)!==file||fs.statSync(file).size>250000)throw Error("Pilot file invalid");
  return JSON.parse(fs.readFileSync(file,"utf8"));
 };
 const plan=recipes=>{
  const cards=report().cards,entries=[],errors=[],ids=new Map(),keys=new Map();
  for(const r of recipes){
   const id=String(r.importRecipeId||r.id),key=String(r.id);
   if(!ids.has(id))ids.set(id,[]);ids.get(id).push(r);
   keys.set(key,(keys.get(key)||0)+1);
  }
  for(const c of cards){
   try{
    const same=ids.get(c.id)||[],raw=same[0];
    if(same.length!==1||!raw?.id||keys.get(String(raw.id))!==1||raw.status!=="approved"||raw.deleted||raw.archived||raw.publishEnabled===false)throw Error("Tarif kimliği veya yayın durumu geçersiz");
    const saved=readSaved(c),src=sourceText(raw);
    if(JSON.stringify(src)!==JSON.stringify({title:saved.source?.title,ingredients:saved.source?.ingredients,steps:saved.source?.steps}))throw Error("Kaynak tarif değişmiş");
    const v=canonicalPilotTranslation(saved.translation);
    const record={version:STANDARD_CARD_VERSION,translationSource:"pilot",semanticRevision:semanticRevision(raw),translationRevision:translationRevision(v),pilotTranslation:v};
    checkedPilotTranslation(raw,c.lang,record,validate);
    const photo=resolvePhoto(raw,mapRecipe(raw));if(!photo)throw Error("Yemek fotoğrafı yok");
    const previous=raw.standardCardLanguages?.[c.lang];
    const active=previous?.version===STANDARD_CARD_VERSION&&previous.translationSource==="pilot"&&previous.semanticRevision===record.semanticRevision&&previous.translationRevision===record.translationRevision&&translationRevision(previous.pilotTranslation??null)===record.translationRevision;
    entries.push({id:c.id,key:String(raw.id),lang:c.lang,record,active,revision:fullRevision(resolveMetadata(raw),photo),previous:previous||null});
   }catch(e){errors.push({id:c.id,lang:c.lang,reason:e.message||"Kart geçersiz"});}
  }
  const token=createHash("sha256").update(JSON.stringify(entries.map(e=>[e.id,e.key,e.lang,e.record.semanticRevision,e.record.translationRevision,e.revision,e.previous]))).digest("hex");
  return {entries,errors,token,active:entries.filter(e=>e.active).length};
 };
 if(writeRecipes&&validate){
  app.get("/admin/standard-card-pilot/activation",requireAdmin,(req,res)=>{
   try{
    const p=plan(readRecipes());res.set("Cache-Control","no-store");
    return res.json({success:true,ready:p.entries.length,active:p.active,total:100,errors:p.errors,token:p.errors.length?null:p.token});
   }catch{return fail(res,409,"Pilot aktivasyon kontrolü tamamlanamadı.");}
  });
  app.post("/admin/standard-card-pilot/activate",requireAdmin,(req,res)=>{
   try{
    const recipes=readRecipes(),p=plan(recipes);
    if(p.errors.length||p.entries.length!==100||req.body?.confirmCount!==100||req.body?.token!==p.token)return fail(res,409,"100 kartın tamamı doğrulanmalı; aktivasyon kontrolünü yenileyin.");
    const updates=new Map();
    for(const e of p.entries.filter(e=>!e.active)){
     if(!updates.has(e.key))updates.set(e.key,{});
     updates.get(e.key)[e.lang]={...e.record,approvedAt:new Date().toISOString()};
    }
    if(updates.size){
     const next=recipes.map(r=>updates.has(String(r.id))?{...r,standardCardLanguages:{...r.standardCardLanguages,...updates.get(String(r.id))}}:r);
     writeRecipes(next,{reason:"standard-card-pilot-activate-100"});
    }
    return res.json({success:true,active:100,newlyActivated:100-p.active,recipeCount:10});
   }catch{return fail(res,409,"Pilot kartları etkinleştirilemedi.");}
  });
 }
 app.get("/admin/standard-card-pilot",requireAdmin,(req,res)=>{
  try{
   const r=report(),recipes=readRecipes(),titles=new Map(recipes.map(raw=>[String(raw.importRecipeId||raw.id),String(raw.originalTitle||raw.originalName||raw.adminTitleTr||raw.title||"")]));
   const grouped=new Map();
   for(const c of r.cards){if(!grouped.has(c.id))grouped.set(c.id,{id:c.id,title:titles.get(c.id)||c.id,languages:[]});grouped.get(c.id).languages.push(c.lang);}
   res.set("Cache-Control","no-store");
   return res.json({success:true,recipes:[...grouped.values()],count:r.cards.length,costUsd:r.cost});
  }catch{return fail(res,409,"Pilot kartları henüz incelemeye hazır değil.");}
 });
 app.get("/admin/standard-card-pilot/:id/:lang",requireAdmin,(req,res)=>{
  const {id,lang}=req.params;
  if(!/^NK-\d{6}$/.test(id)||!validLang(lang))return fail(res,404,"Kart bulunamadı.");
  try{
   const c=report().cards.find(x=>x.id===id&&x.lang===lang);
   if(!c)return fail(res,404,"Kart bulunamadı.");
   const saved=readSaved(c),v=saved.translation,src=saved.source;
   if(!v||!src||typeof v.title!=="string"||!Array.isArray(v.ingredients)||!Array.isArray(v.steps)||v.ingredients.length!==src.ingredients?.length||v.steps.length!==src.steps?.length)return fail(res,409,"Kart içeriği geçersiz.");
   const raw=readRecipes().find(r=>String(r.importRecipeId||r.id)===id&&r.status==="approved"&&!r.deleted&&!r.archived&&r.publishEnabled!==false);
   if(!raw)return fail(res,409,"Güncel tarif bulunamadı.");
   const current=sourceText(raw);
   if(JSON.stringify(current)!==JSON.stringify({title:src.title,ingredients:src.ingredients,steps:src.steps}))return fail(res,409,"Tarif içeriği pilot sonrasında değişti.");
   const photo=resolvePhoto(raw,mapRecipe(raw));if(!photo)return fail(res,409,"Yemek fotoğrafı bulunamadı.");
   const origin=resolveFlag(raw,v,lang);
   const html=buildStandardCard({raw:{...resolveMetadata(raw),region:v.region,relatedCountryRegion:v.region},localized:v,lang,photo,flag:origin.flag,assetBase,countryLabel:origin.label});
   res.set("Cache-Control","no-store");
   return res.json({success:true,html,id,lang});
  }catch{return fail(res,409,"Pilot kartı açılamadı.");}
 });
}
