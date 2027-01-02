// Read-only check against the active catalogue. No API/translation requests.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
const app=path.resolve(process.argv[2]||"/opt/projects/niliskitchen");
const load=rel=>import(pathToFileURL(path.join(app,rel)).href);
const dotenv=await load("node_modules/dotenv/lib/main.js");
dotenv.default.config({path:path.join(app,".env"),quiet:true});
let liveRoot;
try{
 const processes=JSON.parse(execFileSync("pm2",["jlist"],{encoding:"utf8",timeout:10000,maxBuffer:16*1024*1024,stdio:["ignore","pipe","ignore"]}));
 const env=processes.find(p=>p.name==="niliskitchen-api"||p.name==="nilis-kitchen-api")?.pm2_env;
 liveRoot=env?.NILI_STORAGE_ROOT||env?.env?.NILI_STORAGE_ROOT;
}catch{}
const root=path.resolve(app,liveRoot||process.env.NILI_STORAGE_ROOT||".");
const {standardActive,checkedPilotTranslation}=await load("standard-recipe-card.mjs");
const {translationIssues}=await load("card-localization-validation.mjs");
const rows=JSON.parse(fs.readFileSync(path.join(root,"approved-recipes","approved_recipes.json"),"utf8"));
if(!Array.isArray(rows))throw Error("Unexpected catalogue format");
function photo(raw){
 const values=[raw.mediaUrl,raw.fullImage,raw.image,...(Array.isArray(raw.mediaUrls)?raw.mediaUrls:[]),raw.mediaFile&&"/creator-uploads/"+raw.mediaFile];
 for(const value of values.filter(Boolean)){
  let relative;try{const u=new URL(value,"https://api.niliskitchen.com");if(!["api.niliskitchen.com","niliskitchen.com","www.niliskitchen.com"].includes(u.hostname))continue;relative=decodeURIComponent(u.pathname).replace(/^\/+/, "");}catch{continue;}
  if(!/^(creator-uploads|recipe-import-images|optimized-images)\//i.test(relative))continue;
  for(const base of [root,app])for(const name of [relative,relative.replace(/\.webp$/i,"")]){
   const p=path.resolve(base,name);if(!p.startsWith(base+path.sep))continue;
   try{const real=fs.realpathSync(p);if(real.startsWith(base+path.sep)&&fs.statSync(real).isFile())return true;}catch{}
  }
 }return false;
}
let available=0,active=0,invalid=0,missingPhoto=0;const seen=new Set();
for(const raw of rows){
 if(raw.status!=="approved"||raw.publishEnabled===false||raw.deleted||raw.archived||!standardActive(raw,"en"))continue;
 active++;
 try{const t=checkedPilotTranslation(raw,"en",raw.standardCardLanguages.en,translationIssues);
 if(!photo(raw)){missingPhoto++;continue;}
 const n=t.title.trim().toLowerCase();if(!seen.has(n)){seen.add(n);available++;}
 }catch{invalid++;}
}
console.log(JSON.stringify({language:"en",required:50,activeEnglish:active,readyEnglishDistinct:available,invalid,missingPhoto,canBuildSample:available>=50},null,2));
