// Read-only audit. No provider request, state mutation, or card activation.
import fs from "node:fs";
import path from "node:path";
import {sourceText,semanticRevision,standardActive,canonicalPilotTranslation} from "./standard-recipe-card.mjs";
import {translationIssues,normalizeCulinaryCandidate} from "./card-localization-validation.mjs";

export function auditStoredFailures(records,archive,batch) {
 const pair=r=>JSON.stringify([String(r.id),r.lang]);
 const byId=new Map();
 for(const r of records){const id=String(r.id);byId.set(id,byId.has(id)?null:r);}
 const failures=new Map((archive?.failures||[]).map(r=>[pair(r),r]));
 const currentReady=new Set();
 for(const j of batch?.jobs||[]){
  if(j.status==="failed")failures.set(pair(j),j);
  if(j.status==="ready")currentReady.add(pair(j));
 }
 const report={total:0,pass:0,fail:0,noCandidate:0,changed:0,skipped:0,remaining:[]};
 for(const [key,r] of failures){
  const raw=byId.get(String(r.id)),id=r.displayId||r.id;
  if(!raw||raw.status!=="approved"||raw.publishEnabled===false||raw.deleted||raw.archived||standardActive(raw,r.lang)||currentReady.has(key)){report.skipped++;continue;}
  report.total++;
  if(semanticRevision(raw)!==r.revision){report.changed++;continue;}
  if(!r.candidate){report.noCandidate++;continue;}
  try{
   const src=sourceText(raw),candidate=canonicalPilotTranslation(normalizeCulinaryCandidate(src,r.candidate,r.lang));
   const issues=translationIssues(src,candidate,r.lang);
   if(candidate.ingredients.length!==src.ingredients.length||candidate.steps.length!==src.steps.length)issues.unshift("Malzeme/adım sayısı uyuşmuyor");
   if(issues.length){report.fail++;report.remaining.push({id,lang:r.lang,error:issues.join("; ").slice(0,600)});}
   else report.pass++;
  }catch(e){report.fail++;report.remaining.push({id,lang:r.lang,error:String(e.message||e).slice(0,600)});}
 }
 return report;
}

export function auditStorage(root){
 const read=(file,optional=false)=>{
  if(optional&&!fs.existsSync(file))return null;
  return JSON.parse(fs.readFileSync(file,"utf8"));
 };
 const file=path.join(root,"ai-private","standard-card-generation.json");
 return auditStoredFailures(read(path.join(root,"approved-recipes","approved_recipes.json")),read(file+".qa.json",true),read(file,true));
}
