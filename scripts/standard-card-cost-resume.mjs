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
 return {model:MODEL,reasoning_effort:"none",max_completion_tokens:MAX_OUTPUT,response_format:{type:"json_object"},messages:[{role:"system",content:"Translate the Turkish culinary recipe to "+langs[lang]+". Return ONLY a JSON object with title, ingredients (array), steps (array), country, category, region. Keep ingredients and steps in exactly the same order and count. Preserve quantities, fractions, units, cooking times, alternatives, ingredients, preparations and food identity exactly. Never add an ingredient, infer meat or allergens, or omit any source detail. Use a descriptive title ONLY in the target language; do not repeat the Turkish or original dish name (shown separately by the renderer). Every ingredient and every individual step must contain words in the target language, including short steps, headings, times and serving instructions. For Arabic, Russian, Japanese and Chinese, every title, ingredient name and step must use the target script, not a Latin transliteration or unchanged original phrase. Translate every field, not just the title. Turkish un means flour; bulgur is never flour; yenibahar is allspice; kıyma means generic minced meat; et suyu means meat broth; kimyon is cumin; nişasta is starch; galeta unu is breadcrumbs."},{role:"user",content:JSON.stringify(src)}]};
}
function verify(src,value,lang,validate){
 if(!value||!["title","country","category","region"].every(k=>typeof value[k]==="string")||!value.title.trim()||!["ingredients","steps"].every(k=>Array.isArray(value[k])&&value[k].length===src[k].length&&value[k].every(v=>typeof v==="string"&&v.trim())))throw Error("Invalid translation shape/count");
 const issues=validate(src,value,lang);if(issues.length)throw Error("Translation QA: "+issues.join("; "));
 return value;
}
const upperCost=p=>cost(Buffer.byteLength(JSON.stringify(p))+256,MAX_OUTPUT);
async function request(p,key){
 // Built-in fetch; single request, no provider fallback and no automatic retries.
 const res=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(p),signal:AbortSignal.timeout(180000)});
 if(!res.ok)throw Error("OpenAI HTTP "+res.status);
 const json=await res.json(),u=json.usage;
 if(!Number.isInteger(u?.prompt_tokens)||!Number.isInteger(u?.completion_tokens)||u.prompt_tokens<0||u.completion_tokens<0)throw Error("Usage missing; stop");
 return {usage:u,content:json.choices?.[0]?.message?.content,finish:json.choices?.[0]?.finish_reason};
}
const expectedIds=["NK-000001","NK-000002","NK-000003","NK-000005","NK-000007","NK-000008","NK-000009","NK-000011","NK-000013","NK-000014"];
const taskKey=(id,lang)=>id+"/"+lang;
function pending(tasks,results,retryTimeout){
 const old=new Map(results.map(r=>[taskKey(r.id,r.lang),r]));
 return tasks.filter(t=>{const r=old.get(taskKey(t.item.id,t.lang));return !r||r.status==="qa_failed"||(retryTimeout&&r.status==="request_failed"&&r.id==="NK-000002"&&r.lang==="ar");});
}
function atomicJSON(file,value){
 const temp=file+".tmp-"+process.pid;
 fs.writeFileSync(temp,JSON.stringify(value,null,2),{mode:0o600,flag:"wx"});fs.renameSync(temp,file);
}
async function run(){
 const args=process.argv.slice(2);
 if(args[0]==="--self-test"){
  const assert=(await import("node:assert/strict")).default;
  const tasks=["tr","ru","ar","ja"].map(lang=>({item:{id:"NK-000002"},lang}));
  const old=[{id:"NK-000002",lang:"tr",status:"ready"},{id:"NK-000002",lang:"ru",status:"qa_failed"},{id:"NK-000002",lang:"ar",status:"request_failed"}];
  assert.deepEqual(pending(tasks,old,false).map(t=>t.lang),["ru","ja"]);
  assert.deepEqual(pending(tasks,old,true).map(t=>t.lang),["ru","ar","ja"]);
  assert.ok(payload({title:"Test"},"ru").messages[0].content.includes("target script"));
  assert.equal(Object.keys(langs).length,10);
  assert.equal(expectedIds.length,10);
  assert.ok(upperCost(payload({title:"Test"},"ar"))>0);
  assert.throws(()=>verify({ingredients:["a"],steps:["b"]},{title:"t",country:"c",category:"c",region:"",ingredients:["a"],steps:[]},"ar",()=>[]));
  console.log("RESUME SELF-TEST OK (7 assertions; no API calls)");return;
 }
 if(args.length!==1||!["--precheck","--resume-retry-timeout"].includes(args[0]))throw Error("Use --precheck or --resume-retry-timeout");
 const app="/opt/projects/niliskitchen";
 for(const [file,hash] of Object.entries(expected))if(sha(path.join(app,file))!==hash)throw Error("Live module differs: "+file);
 const {sourceText,buildStandardCard}=await import(pathToFileURL(path.join(app,"standard-recipe-card.mjs")));
 const {translationIssues}=await import(pathToFileURL(path.join(app,"card-localization-validation.mjs")));
 const dotenv=await import(pathToFileURL(path.join(app,"node_modules/dotenv/lib/main.js")));
 const env=dotenv.default.parse(fs.readFileSync(path.join(app,".env")));
 const key=env.OPENAI_API_KEY||process.env.OPENAI_API_KEY;if(!key)throw Error("OpenAI API key unavailable");
 const root=path.resolve(process.env.NILI_STORAGE_ROOT||env.NILI_STORAGE_ROOT||app);
 const recipes=JSON.parse(fs.readFileSync(path.join(root,"approved-recipes/approved_recipes.json"),"utf8"));
 const chosen=select(recipes,sourceText,r=>photoOf(r,root,app));
 if(JSON.stringify(chosen.map(i=>i.id))!==JSON.stringify(expectedIds))throw Error("Original recipe selection changed");
 const tasks=chosen.flatMap(item=>Object.keys(langs).map(lang=>({item,lang,p:lang==="tr"?null:payload(source(item),lang)})));
 const dest=fs.readFileSync("/root/nili-card-pilot-20261230.started","utf8").trim();
 if(dest!=="/root/nili-card-pilot-AXh8ld"||fs.realpathSync(dest)!==dest)throw Error("Unexpected pilot directory");
 const reportPath=path.join(dest,"report.json"),old=JSON.parse(fs.readFileSync(reportPath,"utf8"));
 if(old.model!==MODEL||old.planned!==100||old.success!==15||old.results.length!==18||!old.abortReason?.includes("timeout"))throw Error("Prior report does not match the confirmed interrupted pilot");
 const results=new Map(old.results.map(r=>[taskKey(r.id,r.lang),r]));
 if(results.size!==18||[...results.values()].filter(r=>r.status==="ready").length!==15)throw Error("Prior report counts differ");
 const ar=results.get("NK-000001/ar"),ru=results.get("NK-000002/ru"),timeout=results.get("NK-000002/ar");
 if(ar?.status!=="qa_failed"||!ar.reason?.includes("title contains Turkish text")||ru?.status!=="qa_failed"||!ru.reason?.includes("step 10")||timeout?.status!=="request_failed")throw Error("Prior errors differ");
 for(const r of results.values()){
  const t=tasks.find(t=>t.item.id===r.id&&t.lang===r.lang);if(!t)throw Error("Unknown prior item");
  if(r.status==="ready"){
   if(!/^\d{3}-[a-z]{2}\.html$/.test(r.filename)||!fs.existsSync(path.join(dest,r.filename)))throw Error("Ready HTML missing");
   const saved=JSON.parse(fs.readFileSync(path.join(dest,r.filename.replace(".html",".json")),"utf8"));
   if(JSON.stringify(saved.source)!==JSON.stringify(source(t.item)))throw Error("Source changed for "+r.id);
  }
 }
 const todo=pending(tasks,old.results,true);
 if(todo.length!==85)throw Error("Expected 85 remaining cards");
 // Reserve a conservative estimate for the earlier timed-out request whose billing is unknown.
 const timed=tasks.find(t=>t.item.id==="NK-000002"&&t.lang==="ar");
 let reserve=upperCost(timed.p),input=old.inputTokens,output=old.outputTokens,spent=cost(input,output),success=15;
 if(!Number.isInteger(input)||!Number.isInteger(output)||input<0||output<0||Math.abs(spent-old.estimatedUsd)>0.000001)throw Error("Prior usage inconsistent");
 const projected=spent+reserve+todo.reduce((a,t)=>a+(t.p?upperCost(t.p):0),0);
 if(projected>BUDGET)throw Error("Estimated total exceeds threshold $"+BUDGET);
 console.log("RESUME PRECHECK OK — 15 ready preserved; 85 remaining; 2 QA and 1 explicitly retried timeout included");
 console.log("Total conservative estimated ceiling $"+amount(projected)+"; prior measured $"+amount(spent));
 if(args[0]==="--precheck")return;
 const marker=path.join(dest,"resume-20261230.started");
 fs.closeSync(fs.openSync(marker,"wx",0o600)); // One paid resume only.
 fs.copyFileSync(reportPath,path.join(dest,"report-before-resume.json"),fs.constants.COPYFILE_EXCL);
 const history=[...old.results];let abortReason="",failures=0;
 const report=()=>atomicJSON(reportPath,{model:MODEL,planned:100,success,attempted:results.size,inputTokens:input,outputTokens:output,estimatedUsd:spent,unconfirmedCostReserveUsd:reserve,abortReason,results:[...results.values()],attemptHistory:history});
 const save=(r,historyEntry=true)=>{results.set(taskKey(r.id,r.lang),r);if(historyEntry)history.push(r);report();};
 for(const t of todo){
  const {item,lang}=t,src=source(item);let p=t.p,v=src,usage=null;
  const previous=results.get(taskKey(item.id,lang));
  if(previous?.status==="qa_failed"&&p)p={...p,messages:[{...p.messages[0],content:p.messages[0].content+" Prior validation error: "+previous.reason+". Correct this explicitly, preserving source meaning and step count."},p.messages[1]]};
  if(p&&spent+reserve+upperCost(p)>BUDGET){abortReason="Estimated cost threshold";break;}
  if(p){
   save({id:item.id,lang,status:"request_inflight"},false);
   let reply;
   try{reply=await request(p,key);}
   catch(e){
    reserve+=upperCost(p);failures++;
    const reason=String(e.message);save({id:item.id,lang,status:"request_failed",reason});
    console.log(item.id,lang,"REQUEST FAILED",reason);
    // Do not automatically repeat an uncertain request. Stop on non-timeout errors or two consecutive timeouts.
    if(!/timeout|aborted/i.test(reason)||failures>=2){abortReason=reason;break;}
    continue;
   }
   failures=0;usage=reply.usage;input+=usage.prompt_tokens;output+=usage.completion_tokens;spent=cost(input,output);
   try{if(reply.finish!=="stop")throw Error("Incomplete model response");v=verify(src,JSON.parse(reply.content),lang,translationIssues);}
   catch(e){save({id:item.id,lang,status:"qa_failed",reason:String(e.message),usage});console.log(item.id,lang,"QA FAILED",e.message);continue;}
  }
  try{
   const code=clean(item.raw.countryCode||item.raw.countryIso2).toLowerCase();
   const flag=/^[a-z]{2}$/.test(code)&&fs.existsSync(path.join(app,"flags","countries",code+".svg"))?"/flags/countries/"+code+".svg":"";
   const html=buildStandardCard({raw:{...item.raw,region:v.region,relatedCountryRegion:v.region},localized:v,lang,photo:item.image,flag,assetBase:"https://api.niliskitchen.com",countryLabel:v.country});
   const filename="resume-"+item.id+"-"+lang+".html";
   const page='<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(item.src.title)+'</title><body><main class="nk-std-preview">'+html+'</main></body></html>';
   fs.writeFileSync(path.join(dest,filename),page,{mode:0o600,flag:"wx"});
   fs.writeFileSync(path.join(dest,filename.replace(".html",".json")),JSON.stringify({source:src,translation:v},null,2),{mode:0o600,flag:"wx"});
   success++;save({id:item.id,lang,status:"ready",filename,usage});console.log(item.id,lang,"READY",success+"/100","$"+amount(spent));
  }catch(e){save({id:item.id,lang,status:"render_failed",reason:String(e.message),usage});console.log(item.id,lang,"RENDER FAILED",e.message);}
 }
 report();fs.writeFileSync(path.join(dest,"index.html"),'<!doctype html><meta charset="utf-8"><title>Card pilot</title><h1>Standard card pilot</h1><ul>'+[...results.values()].filter(r=>r.filename).map(r=>'<li><a href="'+esc(r.filename)+'">'+esc(r.id+" / "+r.lang)+'</a></li>').join("")+'</ul>',{mode:0o600});
 console.log("FINISHED",success+"/100","COST ESTIMATE $"+amount(spent),"UNCONFIRMED RESERVE $"+amount(reserve),"REPORT",dest,abortReason);
 if(success!==100)process.exitCode=1;
}
run().catch(e=>{console.error("STOP:",e.message);process.exitCode=1;});
