#!/usr/bin/env node
// Isolated standard-card evaluation. No catalog, .env, PM2 or publication writes.
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";

const MODEL="gpt-6-luna", PRICE_IN=0.10, PRICE_OUT=0.50, MAX_OUTPUT=3500;
const LIMIT=10, BUDGET=0.30;
const langs={tr:"Turkish",en:"English",de:"German",fr:"French",es:"Spanish",pt:"Portuguese",ru:"Russian",ar:"Arabic",ja:"Japanese",zh:"Simplified Chinese"};
const clean=v=>String(v??"").trim();
const cost=(input,output)=>(input*PRICE_IN+output*PRICE_OUT)/1e6;
const amount=(v)=>v.toFixed(6);
const sha=p=>createHash("sha1").update("blob "+fs.statSync(p).size+"\0").update(fs.readFileSync(p)).digest("hex");
const expected={"standard-recipe-card.mjs":"7db22cc8fcb8cc8bd3077a7c191281fb1be49cfd","card-localization-validation.mjs":"ee2d5329b62f041ae5bce8f7f071956dde031073"};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function photoOf(raw,root,app){
 const values=[raw.mediaUrl,raw.fullImage,raw.image,...(Array.isArray(raw.mediaUrls)?raw.mediaUrls:[]),raw.mediaFile?"/creator-uploads/"+raw.mediaFile:""];
 for(let v of values){
  v=clean(v).replace(/\\/g,"/").replace(/\/recipe-import-images\/optimized-images\//gi,"/optimized-images/").replace(/\/recipe-import-images\/recipe-import-images\//gi,"/recipe-import-images/");
  if(!v||/\/flags\//i.test(v))continue;
  if(/^https?:\/\//i.test(v)){const u=new URL(v);if(!u.username&&!u.password)return v;continue;}
  const rel=decodeURIComponent(v.split(/[?#]/)[0].replace(/^\/+/,""));
  if(!/^(creator-uploads|recipe-import-images|optimized-images)\//i.test(rel))continue;
  if([root,app].some(base=>{const p=path.resolve(base,rel);return p.startsWith(path.resolve(base)+path.sep)&&fs.existsSync(p)&&fs.statSync(p).isFile()}))return "/"+rel;
 }
 return "";
}
function select(recipes,sourceText,photo){
 const ids=new Set(),countries=new Set(),selected=[],candidates=[];
 for(const raw of recipes){
  if(raw.status!=="approved"||raw.publishEnabled===false||raw.archived||raw.deleted)continue;
  const id=clean(raw.importRecipeId||raw.id),src=sourceText(raw),image=photo(raw);
  if(!id||ids.has(id)||!src.title||!src.ingredients.length||!src.steps.length||!image||JSON.stringify(src).length>8500)continue;
  ids.add(id);candidates.push({id,raw,src,image});
 }
 for(const item of candidates){
  const c=clean(item.raw.countryCode||item.raw.country||item.raw.cuisine).toLowerCase();
  if(!c||countries.has(c))continue;
  countries.add(c);selected.push(item);if(selected.length===LIMIT)return selected;
 }
 for(const item of candidates)if(!selected.includes(item)){selected.push(item);if(selected.length===LIMIT)return selected;}
 throw Error("Fewer than ten complete approved recipes with photos");
}
function source(item){return {...item.src,country:clean(item.raw.country||item.raw.cuisine),category:clean(item.raw.category||item.raw.dishType||item.raw.type),region:clean(item.raw.region||item.raw.relatedCountryRegion)};}
function payload(src,lang){
 return {model:MODEL,reasoning_effort:"none",max_completion_tokens:MAX_OUTPUT,response_format:{type:"json_object"},messages:[{role:"system",content:"Translate the Turkish culinary recipe to "+langs[lang]+". Return ONLY a JSON object with title, ingredients (array), steps (array), country, category, region. Keep ingredients and steps in exactly the same order and count. Preserve quantities, fractions, units, cooking times, alternatives, ingredients, preparations and food identity exactly. Never add an ingredient, infer meat or allergens, or omit any source detail. Use a descriptive translated title. Translate every field, not just the title. Turkish un means flour; bulgur is never flour; yenibahar is allspice; kıyma means generic minced meat; et suyu means meat broth; kimyon is cumin; nişasta is starch; galeta unu is breadcrumbs."},{role:"user",content:JSON.stringify(src)}]};
}
function verify(src,value,lang,validate){
 if(!value||!["title","country","category","region"].every(k=>typeof value[k]==="string")||!value.title.trim()||!["ingredients","steps"].every(k=>Array.isArray(value[k])&&value[k].length===src[k].length&&value[k].every(v=>typeof v==="string"&&v.trim())))throw Error("Invalid translation shape/count");
 const issues=validate(src,value,lang);if(issues.length)throw Error("Translation QA: "+issues.join("; "));
 return value;
}
const upperCost=p=>cost(Buffer.byteLength(JSON.stringify(p))+256,MAX_OUTPUT);
async function request(p,key){
 // Built-in fetch; single request, no provider fallback and no automatic retries.
 const res=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(p),signal:AbortSignal.timeout(90000)});
 if(!res.ok)throw Error("OpenAI HTTP "+res.status);
 const json=await res.json(),u=json.usage;
 if(!Number.isInteger(u?.prompt_tokens)||!Number.isInteger(u?.completion_tokens)||u.prompt_tokens<0||u.completion_tokens<0)throw Error("Usage missing; stop");
 return {usage:u,content:json.choices?.[0]?.message?.content,finish:json.choices?.[0]?.finish_reason};
}
async function run(){
 const args=process.argv.slice(2);
 if(args.includes("--self-test")){
  const assert=(await import("node:assert/strict")).default;
  const raw=Array.from({length:12},(_,i)=>({status:"approved",id:"id"+i,country:"country"+i}));
  const src={title:"Dish",ingredients:["100 g flour"],steps:["Mix"],country:"Country",category:"Snack",region:""};
  assert.equal(select(raw,()=>src,()=>"/photo.jpg").length,10);
  assert.throws(()=>select(raw.slice(0,9),()=>src,()=>"/photo.jpg"));
  assert.equal(verify(src,src,"en",()=>[]),src);
  assert.throws(()=>verify(src,{...src,ingredients:[]},"en",()=>[]));
  assert.throws(()=>verify(src,src,"en",()=>["error"]));
  assert.equal(payload(src,"ja").max_completion_tokens,3500);
  assert.equal(Object.keys(langs).length,10);
  assert.ok(upperCost(payload(src,"en"))>0);
  console.log("SELF-TEST OK (8 assertions; no API requests)");return;
 }
 if(args.length!==1||!["--precheck","--run"].includes(args[0]))throw Error("Use --precheck or --run");
 const app="/opt/projects/niliskitchen";
 for(const [file,hash] of Object.entries(expected))if(sha(path.join(app,file))!==hash)throw Error("Live module differs: "+file);
 const {sourceText,buildStandardCard}=await import(pathToFileURL(path.join(app,"standard-recipe-card.mjs")));
 const {translationIssues}=await import(pathToFileURL(path.join(app,"card-localization-validation.mjs")));
 const dotenv=await import(pathToFileURL(path.join(app,"node_modules/dotenv/lib/main.js")));
 const env=dotenv.default.parse(fs.readFileSync(path.join(app,".env")));
 const key=env.OPENAI_API_KEY||process.env.OPENAI_API_KEY;
 if(!key)throw Error("OpenAI API key unavailable");
 const root=path.resolve(process.env.NILI_STORAGE_ROOT||env.NILI_STORAGE_ROOT||app);
 const recipes=JSON.parse(fs.readFileSync(path.join(root,"approved-recipes/approved_recipes.json"),"utf8"));
 if(!Array.isArray(recipes))throw Error("Invalid recipe data");
 const chosen=select(recipes,sourceText,r=>photoOf(r,root,app));
 const tasks=chosen.flatMap(item=>Object.keys(langs).map(lang=>({item,lang,p:lang==="tr"?null:payload(source(item),lang)})));
 const projected=tasks.reduce((a,t)=>a+(t.p?upperCost(t.p):0),0);
 if(projected>BUDGET)throw Error("Conservative estimated ceiling exceeds $"+BUDGET+": $"+amount(projected));
 console.log("MODEL",MODEL,"RECIPES",chosen.length,"CARDS",tasks.length,"API CALLS",tasks.filter(t=>t.p).length);
 console.log("Conservative token-cost estimate $"+amount(projected)+"; stop threshold $"+BUDGET+"; before taxes");
 chosen.forEach(x=>console.log(x.id,x.src.title));
 if(args[0]==="--precheck"){console.log("PRECHECK OK — no chargeable requests or writes");return;}
 const marker="/root/nili-card-pilot-20261230.started";
 const fd=fs.openSync(marker,"wx",0o600);fs.closeSync(fd); // Prevent accidental paid reruns, including after interruption.
 const dest=fs.mkdtempSync("/root/nili-card-pilot-");fs.chmodSync(dest,0o700);fs.writeFileSync(marker,dest+"\n",{mode:0o600});
 const results=[];let input=0,output=0,spent=0,success=0,abortReason="";
 const report=()=>fs.writeFileSync(path.join(dest,"report.json"),JSON.stringify({model:MODEL,planned:tasks.length,success,attempted:results.length,inputTokens:input,outputTokens:output,estimatedUsd:spent,abortReason,results},null,2),{mode:0o600});
 console.log("REPORT",dest);
 for(const t of tasks){
  const {item,lang,p}=t,src=source(item);
  if(p&&spent+upperCost(p)>BUDGET){abortReason="Estimated cost threshold";break;}
  let v=src,usage=null,filename="";
  if(p){
   let reply;
   try{reply=await request(p,key);}
   catch(e){abortReason=String(e.message);results.push({id:item.id,lang,status:"request_failed"});report();break;}
   usage=reply.usage;input+=usage.prompt_tokens;output+=usage.completion_tokens;spent=cost(input,output);
   try{if(reply.finish!=="stop")throw Error("Incomplete model response");v=verify(src,JSON.parse(reply.content),lang,translationIssues);}
   catch(e){results.push({id:item.id,lang,status:"qa_failed",reason:String(e.message),usage});console.log(item.id,lang,"QA FAILED");report();continue;}
  }
  try{
   const code=clean(item.raw.countryCode||item.raw.countryIso2).toLowerCase();
   const flag=/^[a-z]{2}$/.test(code)&&fs.existsSync(path.join(app,"flags","countries",code+".svg"))?"/flags/countries/"+code+".svg":"";
   const html=buildStandardCard({raw:{...item.raw,region:v.region,relatedCountryRegion:v.region},localized:v,lang,photo:item.image,flag,assetBase:"https://api.niliskitchen.com",countryLabel:v.country});
   filename=String(results.length+1).padStart(3,"0")+"-"+lang+".html";
   const page='<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(item.src.title)+'</title><body><main class="nk-std-preview">'+html+'</main></body></html>';
   fs.writeFileSync(path.join(dest,filename),page,{mode:0o600});
   fs.writeFileSync(path.join(dest,filename.replace(".html",".json")),JSON.stringify({source:src,translation:v},null,2),{mode:0o600});
   success++;results.push({id:item.id,lang,status:"ready",filename,usage});
   console.log(item.id,lang,"READY",success+"/"+tasks.length,"$"+amount(spent));
  }catch(e){results.push({id:item.id,lang,status:"render_failed",reason:String(e.message),usage});console.log(item.id,lang,"RENDER FAILED");}
  report();
 }
 report();fs.writeFileSync(path.join(dest,"index.html"),'<!doctype html><meta charset="utf-8"><title>Card pilot</title><h1>Standard card pilot</h1><ul>'+results.filter(r=>r.filename).map(r=>'<li><a href="'+esc(r.filename)+'">'+esc(r.id+" / "+r.lang)+'</a></li>').join("")+'</ul>',{mode:0o600});
 console.log("FINISHED",success+"/"+tasks.length,"COST ESTIMATE $"+amount(spent),"REPORT",dest,abortReason);
 if(success!==tasks.length)process.exitCode=1;
}
run().catch(e=>{console.error("STOP:",e.message);process.exitCode=1;});
