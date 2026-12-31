import fs from "node:fs";
import path from "node:path";
import {buildStandardCard,sourceText,validLang} from "./standard-recipe-card.mjs";

const filenameOK=/^(?:\d{3}-[a-z]{2}|(?:resume|numbering)-NK-\d{6}-[a-z]{2})\.html$/;
function fail(res,status,error){return res.status(status).json({success:false,error});}
export function mountStandardCardPilotReview(app,{requireAdmin,dir,readRecipes,mapRecipe,resolvePhoto,resolveFlag,assetBase,resolveMetadata=raw=>raw}){
 const report=()=>{
  if(!fs.existsSync(dir)||fs.realpathSync(dir)!==path.resolve(dir))throw Error("Pilot report unavailable");
  const r=JSON.parse(fs.readFileSync(path.join(dir,"report.json"),"utf8"));
  if(r.planned!==100||!Array.isArray(r.results)||r.results.length!==100||r.success!==100)throw Error("Pilot not complete");
  const cards=r.results.filter(x=>x.status==="ready"&&/^NK-\d{6}$/.test(x.id)&&validLang(x.lang)&&filenameOK.test(x.filename));
  if(cards.length!==100||new Set(cards.map(c=>c.id+":"+c.lang)).size!==100)throw Error("Pilot report invalid");
  return {cards,cost:Number(r.estimatedUsd)||0};
 };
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
   const file=path.join(dir,c.filename.replace(".html",".json"));
   if(fs.realpathSync(file)!==file||fs.statSync(file).size>250000)return fail(res,409,"Kart dosyası geçersiz.");
   const saved=JSON.parse(fs.readFileSync(file,"utf8")),v=saved.translation,src=saved.source;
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
