// Standalone sample only. Reads live approved catalogue; never changes recipes or calls translation/payment APIs.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {generateEbookPdf} from "../ebook-book-pdf.mjs";
import {canonicalCountryCode,canonicalCountryName} from "../ebook-country.mjs";
import {sampleContentQuality} from "../ebook-sample-quality.mjs";
const args=process.argv.slice(2),app=path.resolve(args.find(a=>!a.startsWith("--"))||"/opt/projects/niliskitchen");
const get=name=>args.find(a=>a.startsWith("--"+name+"="))?.split("=").slice(1).join("=");
const load=rel=>import(pathToFileURL(path.join(app,rel)).href);
const dotenv=await load("node_modules/dotenv/lib/main.js");dotenv.default.config({path:path.join(app,".env"),quiet:true});
let liveRoot;
try{const processes=JSON.parse(execFileSync("pm2",["jlist"],{encoding:"utf8",timeout:10000,maxBuffer:16*1024*1024,stdio:["ignore","pipe","ignore"]}));const env=processes.find(p=>p.name==="niliskitchen-api"||p.name==="nilis-kitchen-api")?.pm2_env;liveRoot=env?.NILI_STORAGE_ROOT||env?.env?.NILI_STORAGE_ROOT;}catch{}
const root=path.resolve(app,liveRoot||process.env.NILI_STORAGE_ROOT||".");
const {standardActive,checkedPilotTranslation}=await load("standard-recipe-card.mjs"),{translationIssues}=await load("card-localization-validation.mjs"),{servingCalories,createCardMetadataResolver}=await load("standard-card-metadata.mjs");
function exportIngredientText(value) {
  if (!Array.isArray(value)) {
    return String(value || "").replace(/\r\n?/g, "\n");
  }

  return value
    .map(item => {
      if (typeof item === "string") return item;
      return item?.original || item?.originalString || item?.text || item?.name || "";
    })
    .filter(Boolean)
    .join("\n")
    .replace(/\r\n?/g, "\n");
}

function exportInstructionText(recipe) {
  if (typeof recipe?.instructions === "string" && recipe.instructions.trim()) {
    return recipe.instructions.replace(/\r\n?/g, "\n");
  }

  if (Array.isArray(recipe?.instructions)) {
    return exportIngredientText(recipe.instructions);
  }

  const groups = Array.isArray(recipe?.analyzedInstructions)
    ? recipe.analyzedInstructions
    : [];

  return groups
    .flatMap(group => Array.isArray(group?.steps) ? group.steps : [])
    .map((step, index) => `${step?.number || index + 1}. ${step?.step || ""}`.trim())
    .join("\n");
}

const xlsx=createRequire(path.join(app,"package.json"))("xlsx");
const resolveMetadata=createCardMetadataResolver({xlsx,file:path.join(root,"excel-master","nilis-kitchen-professional-master.xlsx"),source:recipe=>({name:recipe.adminTitleTr||recipe.title||"",ingredients:String(recipe.adminIngredientsTr||exportIngredientText(recipe.ingredients)||""),steps:String(recipe.adminInstructionsTr||exportInstructionText(recipe)||"")})});
const rows=JSON.parse(fs.readFileSync(path.join(root,"approved-recipes","approved_recipes.json"),"utf8"));
if(!Array.isArray(rows))throw Error("Unexpected catalogue format");
function photo(raw){
 for(const value of [raw.mediaUrl,raw.fullImage,raw.image,...(Array.isArray(raw.mediaUrls)?raw.mediaUrls:[]),raw.mediaFile&&"/creator-uploads/"+raw.mediaFile].filter(Boolean)){
  let relative;try{const u=new URL(value,"https://api.niliskitchen.com");if(!["api.niliskitchen.com","niliskitchen.com","www.niliskitchen.com"].includes(u.hostname))continue;relative=decodeURIComponent(u.pathname).replace(/^\/+/, "").replace(/^recipe-import-images\/optimized-images\//i,"optimized-images/").replace(/^recipe-import-images\/recipe-import-images\//i,"recipe-import-images/");}catch{continue;}
  if(!/^(creator-uploads|recipe-import-images|optimized-images)\//i.test(relative))continue;
  for(const base of [root,app])for(const name of [relative,relative.replace(/\.webp$/i,"")]){
   const p=path.resolve(base,name);if(!p.startsWith(base+path.sep))continue;
   try{const real=fs.realpathSync(p),realBase=fs.realpathSync(base);if(real.startsWith(realBase+path.sep)&&fs.statSync(real).isFile()&&/\.(jpe?g|png|webp)$/i.test(real))return real;}catch{}
  }
 }return "";
}
const text=v=>typeof v==="number"||typeof v==="string"?String(v).trim():"";
const duration=v=>{const r=text(v);const m=r.match(/^(\d+(?:[.,]\d+)?)\s*(?:dk|dakika|min(?:ute)?s?)?$/i);return m?m[1]+" min":"";};
const seen=new Set(),ids=new Set(),candidates=[];
let active=0,invalid=0,missingPhoto=0,poorContent=0,missingFlag=0;
for(const raw of rows){
 if(raw.status!=="approved"||raw.publishEnabled===false||raw.deleted||raw.archived||!standardActive(raw,"en"))continue;
 active++;
 try{
  const t=checkedPilotTranslation(raw,"en",raw.standardCardLanguages.en,translationIssues),p=photo(raw);
  if(!p){missingPhoto++;continue;}
  if(!sampleContentQuality(t)){poorContent++;continue;}
  const original=text(raw.originalTitle||raw.originalName||t.title),key=original.normalize("NFKC").toLowerCase(),id=text(raw.id);
  if(!id||!key||seen.has(key)||ids.has(id))continue;
  const local=raw.localizations?.en||{},approved=resolveMetadata(raw),kcal=servingCalories(approved.caloriesPerServing??approved.kcalPerServing);
  const d={kolay:"Easy",orta:"Medium",zor:"Hard",easy:"Easy",medium:"Medium",hard:"Hard"}[text(approved.difficulty).toLowerCase()]||"";
  const iso=canonicalCountryCode(raw)||canonicalCountryCode({country:t.country});
  const code=iso.toUpperCase();
  const country=canonicalCountryName(iso,"en");
  const flagPath=iso&&path.join(app,"flags","countries",iso+".svg");
  if(!country||!flagPath||!fs.existsSync(flagPath)||!fs.statSync(flagPath).isFile()){missingFlag++;continue;}
  const sources=text(approved.sourceUrl||approved.verificationSource).split(/[\s;|]+/).filter(v=>/^https?:\/\//i.test(v));
  const quality=[local.description,local.servingSuggestion,local.tip,local.allergens,local.equipment,local.storage,kcal!==""?kcal:null,...sources].filter(v=>text(v)).length;
  candidates.push({id,quality,originalTitle:original,title:t.title,country,countryCode:code,category:t.category,ingredients:t.ingredients,steps:t.steps,flagPath,_localizedLang:"en",_detailsLocalized:true,photoPath:p,servings:text(raw.servings).match(/^\d+(?:\s*[-–]\s*\d+)?/)?.[0]||"",prepTime:duration(raw.prepTimeText||raw.prepTime),cookTime:duration(raw.cookTimeText||raw.cookTime),premiumMeta:{difficulty:d,description:text(local.description||local.localizedSubtitle),subtitle:t.title!==original?t.title:"",servingSuggestion:text(local.servingSuggestion),tip:text(local.tip),allergens:text(local.allergens),equipment:text(local.equipment),storage:text(local.storage||local.storageSuggestion),sources,...(kcal!==""?{nutritionPerServing:{energyKcal:kcal}}:{})}});
  seen.add(key);ids.add(id);
 }catch{invalid++;}
}
// Balanced selection by country and category. Deterministic, no substitutions for customers.
const chosen=[],countries=new Map(),categories=new Map();
while(chosen.length<50&&candidates.length){candidates.sort((a,b)=>(countries.get(a.countryCode)||0)-(countries.get(b.countryCode)||0)||(categories.get(a.category)||0)-(categories.get(b.category)||0)||b.quality-a.quality||a.id.localeCompare(b.id,"en"));const r=candidates.shift();chosen.push(r);countries.set(r.countryCode,(countries.get(r.countryCode)||0)+1);categories.set(r.category,(categories.get(r.category)||0)+1);}
console.log(JSON.stringify({language:"en",active,available:chosen.length+candidates.length,selected:chosen.length,invalid,missingPhoto,poorContent,missingFlag,countries:countries.size,ready:chosen.length===50},null,2));
if(!args.includes("--render"))process.exit(0);
if(chosen.length!==50)throw Error("50 distinct verified English recipes are required; no PDF made");
const output=get("output");if(!output||!path.isAbsolute(output))throw Error("--output=absolute-path is required");
const assetRoot=path.resolve(get("assets")||app);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"nili-sample-photos-"));
try{
 const sharp=createRequire(path.join(app,"package.json"))("sharp");
 for(const [i,r] of chosen.entries()){const p=path.join(temp,i+".jpg");await sharp(r.photoPath,{limitInputPixels:80e6}).rotate().resize({width:1500,height:1900,fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality:85,mozjpeg:true}).toFile(p);r.photoPath=p;}
 const result=generateEbookPdf({book:{lang:"en",title:"Recipes from Around the World"},recipes:chosen,output,assetRoot,chromium:get("chromium")||process.env.NILI_CHROMIUM||"/usr/bin/chromium",allowNoSandbox:args.includes("--allow-no-sandbox")});
 console.log("SAMPLE PDF CREATED (not published): "+JSON.stringify(result));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
