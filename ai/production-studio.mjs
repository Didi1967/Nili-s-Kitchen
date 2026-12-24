import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {titleKey} from "./production-catalog.mjs";

export function createProductionStudio({file,queue,recipeClient,selectDishes,makePrompt,checkDuplicate,snapshotDuplicateCheck,publish,generatePhoto,describeDishes,previewEnabled=false,savePhoto,photoPath,clock=()=>new Date()}){
 let data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{batches:[]};
 let busy=false;
 for(const i of data.batches.flatMap(b=>b.items)){if(["preparing","publishing"].includes(i.state)){i.state="attention";save();}if(i.previewState==="preparing"){i.previewState="attention";save();}}
 function save(){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+"."+randomUUID();fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:"wx"});fs.renameSync(tmp,file);}
 const key=titleKey;
 const day=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).format(clock());
 const find=id=>{const item=data.batches.flatMap(b=>b.items).find(i=>i.id===id);if(!item)throw Error("Unknown item");return item;};
 async function locked(fn){if(busy)throw Error("Studio busy");busy=true;try{return await fn();}finally{busy=false;}}
 function normalizePreview(value){
  if(!value||!["description","ingredients","regionalNote"].every(k=>typeof value[k]==="string"&&value[k].trim()&&value[k].length<=1000))return null;
  return Object.fromEntries(["description","ingredients","regionalNote"].map(k=>[k,value[k].trim()]));
 }
 function queuePreviews(batch,retry=false){
  let changed=false;
  for(const i of batch.items){
   if(i.state!=="proposed")continue;
   if(i.preview&&i.photoReady){if(i.previewState!=="ready"){i.previewState="ready";changed=true;}continue;}
   if(!i.previewState||(retry&&i.previewState==="attention")){i.previewState="queued";changed=true;}
  }if(changed)save();
 }
 async function previewTick(){
  if(previewEnabled){const batch=data.batches.find(b=>b.date===day());if(batch)queuePreviews(batch);}
  const batch=data.batches.find(b=>b.items.some(i=>i.state==="proposed"&&i.previewState==="queued"));if(!batch)return;
  const pending=batch.items.filter(i=>i.state==="proposed"&&i.previewState==="queued");
  const missing=pending.filter(i=>!i.preview);
  if(missing.length){
   for(const i of missing)i.previewState="preparing";save();
   try{
    if(typeof describeDishes!=="function")throw Error("Preview editor unavailable");
    const details=await describeDishes(missing);
    for(const i of missing){const p=normalizePreview(details.find(d=>d?.id===i.id));if(p){i.preview=p;i.previewState="queued";}else i.previewState="attention";}
   }catch{for(const i of missing)i.previewState="attention";}
   save();
  }
  const i=pending.find(i=>i.preview&&i.previewState==="queued");if(!i)return;
  i.previewState="preparing";save();
  try{
   if(!i.photoReady){
    if(typeof generatePhoto!=="function")throw Error("Preview photo unavailable");
    if(photoPath&&fs.existsSync(photoPath(i.id)))i.photoReady=true;
    else {await generatePhoto(i);i.photoReady=true;}
   }
   i.previewState="ready";
  }catch{i.previewState="attention";}
  save();
 }
 async function duplicate(i){if(typeof checkDuplicate!=="function")throw Error("Catalog unavailable");const result=await checkDuplicate(i);if(result!==false)throw Error("Duplicate or unverified catalog");}
 return {
 list:()=>structuredClone(data),
 notifyPending:notify=>locked(async()=>{
  for(const b of data.batches){
   if(!b.notifiedAt&&(!b.notificationAttemptAt||clock().getTime()-Date.parse(b.notificationAttemptAt)>=1800000)){b.notificationAttemptAt=clock().toISOString();save();if(await notify({type:"proposal",date:b.date,items:b.items.map(i=>({dish:i.dish,country:i.country}))})){b.notifiedAt=clock().toISOString();save();}}
   const items=b.items.filter(i=>i.state==="review"&&!i.reviewNotifiedAt&&(!i.reviewNotificationAttemptAt||clock().getTime()-Date.parse(i.reviewNotificationAttemptAt)>=1800000));
   for(const i of items)i.reviewNotificationAttemptAt=clock().toISOString();if(items.length)save();
   if(items.length&&await notify({type:"review",date:b.date,items:items.map(i=>({dish:i.dish,country:i.country}))})){
    for(const i of items)i.reviewNotifiedAt=clock().toISOString();save();
   }
  }
 }),
 propose:()=>locked(async()=>{
 const date=day();if(data.batches.some(b=>b.date===date))return structuredClone(data.batches.find(b=>b.date===date));
 const previous=data.batches.flatMap(b=>b.items).flatMap(i=>[i.dish,i.draft?.["Türkçe Ad"]].filter(Boolean).map(dish=>({dish,country:i.country})));
 const candidates=await selectDishes(previous);if(!Array.isArray(candidates)||candidates.length<9||candidates.length>36)throw Error("Invalid menu");
 const proposalCheck=typeof snapshotDuplicateCheck==="function"?await snapshotDuplicateCheck():checkDuplicate;
 if(typeof proposalCheck!=="function")throw Error("Catalog unavailable");
 const countries=new Set(),names=new Set(),previousKeys=new Set(previous.map(i=>key(i.dish))),items=[];
 for(const c of candidates){if(!c||typeof c.dish!=="string"||typeof c.country!=="string"||!c.dish.trim()||!c.country.trim()||c.dish.length>200||c.country.length>200)continue;
 const n=key(c.dish),k=key(c.countryCode||c.country);if(!n||!k||names.has(n)||countries.has(k)||previousKeys.has(n))continue;
 // Positive duplicates can be skipped; missing/unverified data still blocks the entire batch.
 const result=await proposalCheck(c);
 if(result===true)continue;
 if(result!==false)throw Error("Duplicate or unverified catalog");
 names.add(n);countries.add(k);items.push({id:randomUUID(),dish:c.dish,country:c.country,countryCode:c.countryCode,state:"proposed",...(normalizePreview(c.preview)?{preview:normalizePreview(c.preview)}:{})});
 if(items.length===9)break;
 }
 if(items.length!==9)throw Error("Not enough unique dishes");
 const batch={date,items};data.batches.push(batch);save();if(previewEnabled)queuePreviews(batch);return structuredClone(batch);
 }),
 queuePreviews:date=>locked(async()=>{const batch=data.batches.find(b=>b.date===date);if(!batch)throw Error("Batch not found");if(typeof generatePhoto!=="function"||typeof describeDishes!=="function")throw Error("Preview unavailable");queuePreviews(batch,true);return structuredClone(batch);}),
 approveDish:id=>locked(async()=>{const i=find(id);if(i.state!=="proposed")throw Error("Not proposed");if(previewEnabled&&(!i.preview||!i.photoReady))throw Error("Preview required");const b=data.batches.find(b=>b.items.includes(i));if(b.items.filter(x=>x.approvedAt||!["proposed","rejected"].includes(x.state)).length>=7)throw Error("Seven video limit");await duplicate(i);i.approvedAt=clock().toISOString();i.state="approved";save();return structuredClone(i);}),
 reject:id=>locked(async()=>{const i=find(id);if(!["proposed","review"].includes(i.state))throw Error("Cannot reject");i.state="rejected";save();}),
 tick:()=>locked(async()=>{for(const i of data.batches.flatMap(b=>b.items)){
 if(i.state==="approved"){i.state="preparing";save();try{await duplicate(i);i.draft=await recipeClient.generate({dish:i.dish,country:i.country,language:"tr"});await duplicate(i);if(generatePhoto&&!i.photoReady){try{await generatePhoto(i);i.photoReady=true;}catch{i.photoReady=false;}save();}const prompt=await makePrompt(i);i.jobId=queue.enqueue(prompt).id;i.state="video";save();}catch{i.state="attention";i.problem="Tarif veya video hazırlığı tamamlanamadı";save();}}
 if(i.state==="video"){let j=queue.list().find(j=>j.id===i.jobId);if(!j){i.state="attention";save();continue;}try{if(j.state==="queued"){const today=day();if(data.batches.flatMap(b=>b.items).filter(x=>x.submissionDay===today).length>=7)continue;i.submissionDay=today;save();j=await queue.submit(j.id);}else if(["submitted","running"].includes(j.state))j=await queue.refresh(j.id);}catch{continue;}if(j.state==="succeeded"&&typeof j.videoUrl==="string"&&j.videoUrl.startsWith("https://")){i.videoUrl=j.videoUrl;i.state="review";save();}else if(["failed","uncertain","cancelled","succeeded"].includes(j.state)){i.state="attention";save();}}
 }await previewTick();}),
 photoFile:id=>{const i=find(id);if(!i.photoReady||!photoPath)throw Error("Photo unavailable");return photoPath(id);},
 attachPhoto:(id,buffer)=>locked(async()=>{const i=find(id);if(!["review","proposed"].includes(i.state)||i.photoReady||!savePhoto)throw Error("Photo upload not available");await savePhoto(id,buffer);i.photoReady=true;if(i.preview)i.previewState="ready";save();return structuredClone(i);}),
 approveVideo:id=>locked(async()=>{const i=find(id);if(i.state!=="review")throw Error("Video not ready");if(photoPath&&!i.photoReady)throw Error("Recipe photo required");await duplicate(i);i.state="publishing";save();try{if(typeof publish!=="function")throw Error("Publisher unavailable");i.publication=await publish(structuredClone(i));i.state="published";save();}catch{i.state="attention";i.problem="Yayın sonucu kontrol edilmeli";save();throw Error("Publication needs reconciliation");}return structuredClone(i);})
 };
}

