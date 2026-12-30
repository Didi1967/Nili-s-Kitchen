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
const IDS=["NK-000002","NK-000013"],BAD=["ru","ar","ja","zh"];
function splitFixed(raw){
 const value=raw.adminInstructionsTr||raw.instructions||raw.steps;
 if(typeof value!=="string")throw Error("Expected original numbered instruction text");
 return value.replace(/\\n/g,"\n").split(/\r?\n|(?<!\S)(?=\d{1,3}[.)]\s+)/).map(x=>x.replace(/^\s*\d{1,3}[.)]\s*/,"").trim()).filter(Boolean);
}
function removeAt(a,i){return a.filter((_,n)=>n!==i);}
function repairSource(raw,old){
 if(old.steps.length!==11||old.steps[9]!=="1")throw Error("Unexpected source artifact");
 const steps=splitFixed(raw);
 if(JSON.stringify(steps)!==JSON.stringify(removeAt(old.steps,9)))throw Error("Corrected parsing differs beyond the proven stray numbering");
 return {...old,steps};
}
const keyOf=(id,lang)=>id+"/"+lang;
function atomicJSON(file,value){
 const temp=file+".tmp-"+process.pid;
 fs.writeFileSync(temp,JSON.stringify(value,null,2),{mode:0o600,flag:"wx"});fs.renameSync(temp,file);
}
async function run(){
 const args=process.argv.slice(2);
 if(args[0]==="--self-test"){
  const assert=(await import("node:assert/strict")).default;
  const raw={instructions:Array.from({length:10},(_,i)=>(i+1)+". Step "+(i+1)).join("\n")};
  const old={steps:[...Array.from({length:9},(_,i)=>"Step "+(i+1)),"1","Step 10"]};
  assert.deepEqual(repairSource(raw,old).steps,Array.from({length:10},(_,i)=>"Step "+(i+1)));
  assert.deepEqual(splitFixed({instructions:"9. Mix. 10. Serve. 11. Cool."}),["Mix.","Serve.","Cool."]);
  assert.deepEqual(splitFixed({instructions:"1. Use 1–2 cm. 2. Bake 10 min."}),["Use 1–2 cm.","Bake 10 min."]);
  assert.throws(()=>repairSource({instructions:"1. Different"},old));
  assert.equal(removeAt(old.steps,9).length,10);
  console.log("REPAIR SELF-TEST OK (5 assertions; no API calls)");return;
 }
 if(args.length!==1||!["--precheck","--repair"].includes(args[0]))throw Error("Use --precheck or --repair");
 const app="/opt/projects/niliskitchen";
 for(const [f,h] of Object.entries(expected))if(sha(path.join(app,f))!==h)throw Error("Live module differs: "+f);
 const {sourceText,buildStandardCard}=await import(pathToFileURL(path.join(app,"standard-recipe-card.mjs")));
 const {translationIssues}=await import(pathToFileURL(path.join(app,"card-localization-validation.mjs")));
 const dotenv=await import(pathToFileURL(path.join(app,"node_modules/dotenv/lib/main.js")));
 const env=dotenv.default.parse(fs.readFileSync(path.join(app,".env")));
 const key=env.OPENAI_API_KEY||process.env.OPENAI_API_KEY;if(!key)throw Error("OpenAI API key unavailable");
 const root=path.resolve(process.env.NILI_STORAGE_ROOT||env.NILI_STORAGE_ROOT||app);
 const recipes=JSON.parse(fs.readFileSync(path.join(root,"approved-recipes/approved_recipes.json"),"utf8"));
 const dest=fs.readFileSync("/root/nili-card-pilot-20261230.started","utf8").trim();
 if(dest!=="/root/nili-card-pilot-AXh8ld"||fs.realpathSync(dest)!==dest)throw Error("Unexpected pilot directory");
 const reportPath=path.join(dest,"report.json"),old=JSON.parse(fs.readFileSync(reportPath,"utf8"));
 if(old.model!==MODEL||old.planned!==100||old.success!==92||old.results.length!==100)throw Error("Unexpected pilot report");
 const results=new Map(old.results.map(r=>[keyOf(r.id,r.lang),r]));
 const failures=[...results.values()].filter(r=>r.status!=="ready");
 if(results.size!==100||failures.length!==8||failures.some(r=>!IDS.includes(r.id)||!BAD.includes(r.lang)||r.status!=="qa_failed"||!r.reason?.includes("step 10 is not in")))throw Error("Failure set differs");
 const tasks=[];
 for(const id of IDS){
  const raw=recipes.find(r=>clean(r.importRecipeId||r.id)===id&&r.status==="approved"&&r.publishEnabled!==false&&!r.archived&&!r.deleted);
  if(!raw)throw Error("Recipe unavailable "+id);
  const srcOld=source({raw,src:sourceText(raw)});
  const src=repairSource(raw,srcOld),image=photoOf(raw,root,app);if(!image)throw Error("Missing photo");
  for(const lang of Object.keys(langs)){
   const prior=results.get(keyOf(id,lang));
   let local=null,p=null;
   if(prior.status==="ready"){
    if(!/^(?:\d{3}-[a-z]{2}|resume-NK-\d{6}-[a-z]{2})\.html$/.test(prior.filename)||!fs.existsSync(path.join(dest,prior.filename)))throw Error("Original card missing");
    const saved=JSON.parse(fs.readFileSync(path.join(dest,prior.filename.replace(".html",".json")),"utf8"));
    if(JSON.stringify(saved.source)!==JSON.stringify(srcOld)||saved.translation.steps.length!==11)throw Error("Source revision or translation changed");
    local={...saved.translation,steps:removeAt(saved.translation.steps,9)};
    if(lang!=="tr")verify(src,local,lang,translationIssues);
   }else{
    p=payload(src,lang);p.messages[0].content+=" The source has exactly ten real steps; do not create any numbering-only step.";
   }
   tasks.push({id,lang,raw,src,image,prior,local,p});
  }
 }
 let input=old.inputTokens,output=old.outputTokens,spent=cost(input,output),reserve=old.unconfirmedCostReserveUsd||0,success=92;
 if(!Number.isInteger(input)||!Number.isInteger(output)||input<0||output<0||Math.abs(spent-old.estimatedUsd)>0.000001)throw Error("Prior usage inconsistent");
 const projected=spent+reserve+tasks.reduce((a,t)=>a+(t.p?upperCost(t.p):0),0);
 if(projected>BUDGET)throw Error("Estimated cost threshold exceeded");
 console.log("REPAIR PRECHECK OK — 2 recipes, 12 existing translations repaired without API, 8 missing translations");
 console.log("Conservative total estimated ceiling $"+amount(projected));
 if(args[0]==="--precheck")return;
 fs.closeSync(fs.openSync(path.join(dest,"repair-20261230.started"),"wx",0o600));
 fs.copyFileSync(reportPath,path.join(dest,"report-before-numbering-repair.json"),fs.constants.COPYFILE_EXCL);
 const history=[...(old.attemptHistory||old.results)];let abortReason="";
 const report=()=>atomicJSON(reportPath,{model:MODEL,planned:100,success,attempted:results.size,inputTokens:input,outputTokens:output,estimatedUsd:spent,unconfirmedCostReserveUsd:reserve,abortReason,results:[...results.values()],attemptHistory:history});
 const save=(r,record=true)=>{results.set(keyOf(r.id,r.lang),r);if(record)history.push(r);report();};
 // Re-render the 12 already translated cards first, never charging for them.
 for(const t of tasks.sort((a,b)=>Number(Boolean(a.p))-Number(Boolean(b.p)))){
  const {id,lang,raw,src,image,p,prior}=t;let v=t.local,usage=prior.usage;
  if(p){
   if(spent+reserve+upperCost(p)>BUDGET){abortReason="Estimated cost threshold";break;}
   save({id,lang,status:"request_inflight"},false);
   let reply;
   try{reply=await request(p,key);}
   catch(e){reserve+=upperCost(p);abortReason=String(e.message);save({id,lang,status:"request_failed",reason:abortReason});break;}
   usage=reply.usage;input+=usage.prompt_tokens;output+=usage.completion_tokens;spent=cost(input,output);
   try{if(reply.finish!=="stop")throw Error("Incomplete response");v=verify(src,JSON.parse(reply.content),lang,translationIssues);}
   catch(e){save({id,lang,status:"qa_failed",reason:String(e.message),usage});console.log(id,lang,"QA FAILED",e.message);continue;}
  }
  try{
   const code=clean(raw.countryCode||raw.countryIso2).toLowerCase(),flag=/^[a-z]{2}$/.test(code)&&fs.existsSync(path.join(app,"flags","countries",code+".svg"))?"/flags/countries/"+code+".svg":"";
   const html=buildStandardCard({raw:{...raw,region:v.region,relatedCountryRegion:v.region},localized:v,lang,photo:image,flag,assetBase:"https://api.niliskitchen.com",countryLabel:v.country});
   const filename="numbering-"+id+"-"+lang+".html";
   fs.writeFileSync(path.join(dest,filename),'<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(src.title)+'</title><body><main class="nk-std-preview">'+html+'</main></body></html>',{mode:0o600,flag:"wx"});
   fs.writeFileSync(path.join(dest,filename.replace(".html",".json")),JSON.stringify({source:src,translation:v},null,2),{mode:0o600,flag:"wx"});
   if(p)success++;
   save({id,lang,status:"ready",filename,usage,numberingRepair:true,previousFilename:prior.filename});console.log(id,lang,p?"NEW":"RENDERED WITHOUT API",success+"/100","$"+amount(spent));
  }catch(e){if(p)save({id,lang,status:"render_failed",reason:String(e.message),usage});abortReason=String(e.message);break;}
 }
 report();fs.writeFileSync(path.join(dest,"index.html"),'<!doctype html><meta charset="utf-8"><title>Card pilot</title><h1>Standard card pilot</h1><ul>'+[...results.values()].filter(r=>r.filename).map(r=>'<li><a href="'+esc(r.filename)+'">'+esc(r.id+" / "+r.lang)+'</a></li>').join("")+'</ul>',{mode:0o600});
 console.log("FINISHED",success+"/100","COST ESTIMATE $"+amount(spent),"UNCONFIRMED RESERVE $"+amount(reserve),"REPORT",dest,abortReason);
 if(success!==100||abortReason)process.exitCode=1;
}
run().catch(e=>{console.error("STOP:",e.message);process.exitCode=1;});
