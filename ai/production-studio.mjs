import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {titleKey} from "./production-catalog.mjs";
import {validateChatPackage} from "./production-chat-package.mjs";

// Never persist raw provider messages, requests, prompts, or credentials.
export function previewErrorCode(error){
 const message=typeof error?.message==="string"?error.message:"";
 if([400,403].includes(error?.status)&&/organi[sz]ation.{0,80}verif|verif.{0,80}organi[sz]ation/i.test(message))return "OPENAI_ORGANIZATION_VERIFICATION_REQUIRED";
 if(["billing_hard_limit_reached","insufficient_quota","billing_not_active"].includes(error?.code))return "OPENAI_BILLING_OR_QUOTA";
 if(error?.name==="APIConnectionTimeoutError")return "OPENAI_TIMEOUT";
 if(error?.name==="APIConnectionError")return "OPENAI_CONNECTION_ERROR";
 if([400,401,403,404,408,409,422,429,500,502,503,504].includes(error?.status))return "OPENAI_HTTP_"+error.status;
 if(["EACCES","EPERM","ENOSPC","EROFS","ENOENT","EEXIST"].includes(error?.code))return "PHOTO_FILE_"+error.code;
 if(message==="Duplicate or unverified catalog")return "DUPLICATE_OR_UNVERIFIED_CATALOG";
 if(message==="Catalog unavailable")return "CATALOG_UNAVAILABLE";
 if(message==="Not enough unique dishes")return "INSUFFICIENT_NEW_DISHES";
 if(message==="Invalid video prompt")return "INVALID_VIDEO_PROMPT";
 if(message==="Incomplete professional recipe")return "INCOMPLETE_RECIPE";
 if(message==="Image model not configured")return "IMAGE_MODEL_NOT_CONFIGURED";
 if(message==="Photo generation did not return image bytes")return "IMAGE_BYTES_MISSING";
 if(message==="Invalid photo"||message==="Invalid photo identity")return "IMAGE_INVALID";
 if(message==="Preview editor unavailable"||message==="Preview photo unavailable")return "PREVIEW_NOT_CONFIGURED";
 return "PREVIEW_UNKNOWN_ERROR";
}

export function createProductionStudio({file,queue,recipeClient,selectDishes,makePrompt,checkDuplicate,snapshotDuplicateCheck,publish,generatePhoto,describeDishes,previewEnabled=false,chatMode=false,manualApiMode=false,manualApiReady=false,savePhoto,photoPath,clock=()=>new Date()}){
 let data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{batches:[]};
 let busy=false;
 // A crash during paid work is ambiguous: pause until an explicit Admin retry.
 if(manualApiMode&&data.manualRun?.state==="running"){data.manualRun.state="attention";data.manualRun.code="INTERRUPTED_MANUAL_RUN";save();}
 const complete=i=>Boolean(i.preview&&i.photoReady&&(!manualApiMode||(i.draft&&i.videoPrompt)));

 for(const i of data.batches.flatMap(b=>b.items)){if(["preparing","publishing"].includes(i.state)){i.state="attention";save();}if(i.previewState==="preparing"){i.previewState="attention";save();}}
 // Old versions did not persist photo errors. Do not restart their failed queue automatically.
 if(!chatMode&&!data.previewBlock){
  const previous=[...data.batches].reverse().find(b=>b.items.some(i=>i.state==="proposed"&&i.previewState==="attention"&&!i.photoReady));
  if(previous)blockPreviews(previous,"PREVIOUS_PREVIEW_FAILURE");
 }
 function save(){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+"."+randomUUID();fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:"wx"});fs.renameSync(tmp,file);}
 const key=titleKey;
 const day=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).format(clock());
 const find=id=>{const item=data.batches.flatMap(b=>b.items).find(i=>i.id===id);if(!item)throw Error("Unknown item");return item;};
 async function locked(fn){if(busy)throw Error("Studio busy");busy=true;try{return await fn();}finally{busy=false;}}
 function normalizePreview(value){
  if(!value||!["description","ingredients","regionalNote"].every(k=>typeof value[k]==="string"&&value[k].trim()&&value[k].length<=1000))return null;
  return Object.fromEntries(["description","ingredients","regionalNote"].map(k=>[k,value[k].trim()]));
 }
 function blockPreviews(batch,code){
  data.previewBlock={date:batch.date,code,at:clock().toISOString()};
  for(const i of batch.items){
   if(i.state==="proposed"&&!complete(i)){
    i.previewState="attention";i.previewFailureCode=code;i.problem="Fotoğraf/önizleme kuyruğu durduruldu: "+code;
   }
  }
  save();
 }
 function queuePreviews(batch,retry=false){
  let changed=false;
  if(data.previewBlock){
   if(!retry){
    for(const i of batch.items)if(i.state==="proposed"&&!complete(i)&&i.previewState!=="attention"){i.previewState="attention";i.previewFailureCode=data.previewBlock.code;i.problem="Fotoğraf/önizleme kuyruğu durduruldu: "+data.previewBlock.code;changed=true;}
    if(changed)save();return;
   }
   delete data.previewBlock;changed=true;
  }
  for(const i of batch.items){
   if(i.state!=="proposed")continue;
   if(complete(i)){if(i.previewState!=="ready"){i.previewState="ready";changed=true;}continue;}
   if(!i.previewState||(retry&&["attention","ready","awaiting_upload"].includes(i.previewState))){i.previewState="queued";delete i.previewFailureCode;if(i.problem?.startsWith("Fotoğraf/önizleme kuyruğu"))delete i.problem;changed=true;}
  }if(changed)save();
 }
 async function previewTick(){
  if(chatMode)return;
  if(!manualApiMode&&previewEnabled){const batch=data.batches.find(b=>b.date===day());if(batch)queuePreviews(batch);}
  if(data.previewBlock)return;
  const batch=data.batches.find(b=>(!manualApiMode||data.manualRun?.state==="running"&&b.date===data.manualRun.date)&&b.items.some(i=>i.state==="proposed"&&i.previewState==="queued"));if(!batch)return;
  const pending=batch.items.filter(i=>i.state==="proposed"&&i.previewState==="queued");
  const missing=pending.filter(i=>!i.preview);
  if(missing.length){
   for(const i of missing)i.previewState="preparing";save();
   try{
    if(typeof describeDishes!=="function")throw Error("Preview editor unavailable");
    const details=await describeDishes(missing);
    for(const i of missing){const p=normalizePreview(details.find(d=>d?.id===i.id));if(p){i.preview=p;i.previewState="queued";}else i.previewState="attention";}
   }catch(error){blockPreviews(batch,previewErrorCode(error));return;}
   if(missing.some(i=>!i.preview)){blockPreviews(batch,"PREVIEW_DETAILS_INCOMPLETE");return;}
   save();
  }
  const i=pending.find(i=>i.preview&&i.previewState==="queued");if(!i)return;
  i.previewState="preparing";save();
  try{
   if(manualApiMode){
    await duplicate(i);
    if(!i.draft){i.draft=await recipeClient.generate({dish:i.dish,country:i.country,language:"tr"});save();}
    await duplicate(i);
    const aliases=new Set([i.dish,i.draft?.["Türkçe Ad"]].map(key).filter(Boolean));
    if([...data.batches,...(data.supersededBatches||[])].flatMap(b=>b.items).some(other=>other.id!==i.id&&[other.dish,other.draft?.["Türkçe Ad"]].map(key).some(k=>k&&aliases.has(k))))throw Error("Duplicate or unverified catalog");
    if(!i.videoPrompt){i.videoPrompt=await makePrompt(i);save();}
   }
   if(!i.photoReady){
    if(typeof generatePhoto!=="function")throw Error("Preview photo unavailable");
    if(photoPath&&fs.existsSync(photoPath(i.id)))i.photoReady=true;
    else {await generatePhoto(i);i.photoReady=true;}
   }
   i.previewState="ready";delete i.previewFailureCode;if(i.problem?.startsWith("Fotoğraf/önizleme kuyruğu"))delete i.problem;
  }catch(error){blockPreviews(batch,previewErrorCode(error));return;}
  save();
 }
 async function duplicate(i){if(typeof checkDuplicate!=="function")throw Error("Catalog unavailable");const result=await checkDuplicate(i);if(result!==false)throw Error("Duplicate or unverified catalog");}
 async function proposeBatch(date){
 if(data.batches.some(b=>b.date===date))return structuredClone(data.batches.find(b=>b.date===date));
 const previous=[...data.batches,...(data.supersededBatches||[])].flatMap(b=>b.items).flatMap(i=>[i.dish,i.draft?.["Türkçe Ad"]].filter(Boolean).map(dish=>({dish,country:i.country})));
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
 const batch={date,items};data.batches.push(batch);save();if(previewEnabled&&!manualApiMode)queuePreviews(batch);return structuredClone(batch);
 }
 async function manualTick(){
  if(!manualApiMode||chatMode||!manualApiReady||!data.manualRun)return;
  const run=data.manualRun;
  if(run.state==="queued"){
   if(run.date!==day()){run.state="attention";run.code="MANUAL_RUN_EXPIRED";save();return;}
   run.state="running";save();
   try{
    const existing=data.batches.find(b=>b.date===run.date);
    if(!existing)await proposeBatch(run.date);
    const batch=data.batches.find(b=>b.date===run.date);
    const check=typeof snapshotDuplicateCheck==="function"?await snapshotDuplicateCheck():checkDuplicate;
    if(typeof check!=="function")throw Error("Catalog unavailable");
    for(const item of batch.items.filter(i=>i.state==="proposed"))if(await check(item)!==false)throw Error("Duplicate or unverified catalog");
    queuePreviews(batch,true);
   }catch(error){run.state="attention";run.code=previewErrorCode(error);save();return;}
  }
  if(run.state!=="running")return;
  await previewTick();
  const batch=data.batches.find(b=>b.date===run.date);
  if(data.previewBlock){run.state="attention";run.code=data.previewBlock.code;save();}
  else if(batch&&!batch.items.some(i=>i.state==="proposed"&&!complete(i))){run.state="ready";delete run.code;save();}
 }
 return {
 list:()=>structuredClone(data),
 notifyPending:notify=>locked(async()=>{
  for(const b of data.batches){
   if((!manualApiMode||data.manualRun?.date===b.date&&data.manualRun.state==="ready")&&!b.notifiedAt&&(!b.notificationAttemptAt||clock().getTime()-Date.parse(b.notificationAttemptAt)>=1800000)){b.notificationAttemptAt=clock().toISOString();save();if(await notify({type:"proposal",date:b.date,items:b.items.map(i=>({dish:i.dish,country:i.country}))})){b.notifiedAt=clock().toISOString();save();}}
   const items=b.items.filter(i=>i.state==="review"&&!i.reviewNotifiedAt&&(!i.reviewNotificationAttemptAt||clock().getTime()-Date.parse(i.reviewNotificationAttemptAt)>=1800000));
   for(const i of items)i.reviewNotificationAttemptAt=clock().toISOString();if(items.length)save();
   if(items.length&&await notify({type:"review",date:b.date,items:items.map(i=>({dish:i.dish,country:i.country}))})){
    for(const i of items)i.reviewNotifiedAt=clock().toISOString();save();
   }
  }
 }),
 propose:()=>locked(async()=>{
 if(chatMode)throw Error("ChatGPT package required");
 if(manualApiMode)throw Error("Manual start required");
 return proposeBatch(day());
 }),
 startManual:()=>locked(async()=>{
 if(!manualApiMode||chatMode||!manualApiReady)throw Error("Manual API unavailable");
 const date=day();
 if(["queued","running"].includes(data.manualRun?.state))return structuredClone(data.manualRun);
 const existing=data.batches.find(b=>b.date===date);
 if(existing&&!existing.items.some(i=>i.state==="proposed"&&!complete(i))){data.manualRun={date,state:"ready"};save();return structuredClone(data.manualRun);}
 data.manualRun={date,state:"queued"};save();return structuredClone(data.manualRun);
 }),
 importChatPackage:input=>locked(async()=>{
 if(!chatMode)throw Error("ChatGPT package mode disabled");
 const items=validateChatPackage(input),date=day();
 const existing=data.batches.find(b=>b.date===date);
 if(existing?.items.some(i=>i.approvedAt||!["proposed","rejected"].includes(i.state)))throw Error("Batch already approved");
 const history=[...data.batches.filter(b=>b!==existing),...(data.supersededBatches||[])];
 const oldKeys=new Set(history.flatMap(b=>b.items.flatMap(i=>[i.dish,i.draft?.["Türkçe Ad"]].map(key).filter(Boolean))));
 const incoming=new Set(),snapshot=typeof snapshotDuplicateCheck==="function"?await snapshotDuplicateCheck():checkDuplicate;
 if(typeof snapshot!=="function")throw Error("Catalog unavailable");
 const prepared=[];
 for(const item of items){
  const keys=[key(item.dish),key(item.draft["Türkçe Ad"])].filter(Boolean);
  if(keys.some(k=>incoming.has(k)||oldKeys.has(k)))throw Error("Duplicate ChatGPT package title");
  if(await snapshot(item)!==false)throw Error("Duplicate or unverified catalog");
  keys.forEach(k=>incoming.add(k));
  const previous=existing?.items.find(i=>key(i.dish)===key(item.dish)&&key(i.country)===key(item.country));
  if(previous?.state==="rejected")throw Error("Previously rejected dish");
  // Never replace a previously uploaded photo automatically.
  prepared.push({...item,id:previous?.id||randomUUID(),state:previous?.state==="rejected"?"rejected":"proposed",photoReady:Boolean(previous?.photoReady),previewState:previous?.photoReady?"ready":"awaiting_upload",chatPackage:true});
 }
 if(existing){
  const same=prepared.every(i=>existing.items.some(o=>o.id===i.id));
  if(!same&&!input.replaceUnapproved)throw Error("Different daily batch");
  if(!same){
   data.supersededBatches??=[];
   data.supersededBatches.push({date:existing.date,items:existing.items.filter(o=>!prepared.some(i=>i.id===o.id))});
  }
  existing.items=prepared;
 }else data.batches.push({date,items:prepared});
 delete data.previewBlock;save();
 return {date,items:prepared.map(i=>({id:i.id,photoFile:i.photoFile,photoReady:i.photoReady}))};
 }),
 queuePreviews:date=>locked(async()=>{if(manualApiMode)throw Error("Manual start required");if(chatMode)throw Error("ChatGPT package required");const batch=data.batches.find(b=>b.date===date);if(!batch)throw Error("Batch not found");if(typeof generatePhoto!=="function"||typeof describeDishes!=="function")throw Error("Preview unavailable");queuePreviews(batch,true);return structuredClone(batch);}),
 approveDish:id=>locked(async()=>{const i=find(id);if(i.state!=="proposed")throw Error("Not proposed");if((previewEnabled||chatMode||manualApiMode)&&!complete(i))throw Error("Preview required");if(chatMode&&(!i.chatPackage||!i.draft||!i.videoPrompt))throw Error("ChatGPT package required");const b=data.batches.find(b=>b.items.includes(i));if(b.items.filter(x=>x.approvedAt||!["proposed","rejected"].includes(x.state)).length>=7)throw Error("Seven video limit");await duplicate(i);i.approvedAt=clock().toISOString();i.state="approved";save();return structuredClone(i);}),
 reject:id=>locked(async()=>{const i=find(id);if(!["proposed","review"].includes(i.state))throw Error("Cannot reject");i.state="rejected";save();}),
 tick:()=>locked(async()=>{for(const i of data.batches.flatMap(b=>b.items)){
 if(i.state==="approved"){i.state="preparing";save();try{await duplicate(i);if(chatMode||manualApiMode){if((chatMode&&!i.chatPackage)||!i.draft||!i.videoPrompt||!i.photoReady)throw Error("ChatGPT package required");}else if(!i.draft){i.draft=await recipeClient.generate({dish:i.dish,country:i.country,language:"tr"});}await duplicate(i);if(!chatMode&&!manualApiMode&&generatePhoto&&!i.photoReady){try{await generatePhoto(i);i.photoReady=true;}catch{i.photoReady=false;}save();}const prompt=i.videoPrompt||await makePrompt(i);i.jobId=queue.enqueue(prompt).id;i.state="video";save();}catch{i.state="attention";i.problem="Tarif veya video hazırlığı tamamlanamadı";save();}}
 if(i.state==="video"){let j=queue.list().find(j=>j.id===i.jobId);if(!j){i.state="attention";save();continue;}try{if(j.state==="queued"){const today=day();if(data.batches.flatMap(b=>b.items).filter(x=>x.submissionDay===today).length>=7)continue;i.submissionDay=today;save();j=await queue.submit(j.id);}else if(["submitted","running"].includes(j.state))j=await queue.refresh(j.id);}catch{continue;}if(j.state==="succeeded"&&typeof j.videoUrl==="string"&&j.videoUrl.startsWith("https://")){i.videoUrl=j.videoUrl;i.state="review";save();}else if(["failed","uncertain","cancelled","succeeded"].includes(j.state)){i.state="attention";save();}}
 }if(manualApiMode)await manualTick();else await previewTick();}),
 photoFile:id=>{const i=find(id);if(!i.photoReady||!photoPath)throw Error("Photo unavailable");return photoPath(id);},
 attachPhoto:(id,buffer)=>locked(async()=>{const i=find(id);if(!["review","proposed"].includes(i.state)||i.photoReady||!savePhoto)throw Error("Photo upload not available");await savePhoto(id,buffer);i.photoReady=true;if(complete(i))i.previewState="ready";delete i.previewFailureCode;if(i.problem?.startsWith("Fotoğraf/önizleme kuyruğu"))delete i.problem;save();return structuredClone(i);}),
 approveVideo:id=>locked(async()=>{const i=find(id);if(i.state!=="review")throw Error("Video not ready");if(photoPath&&!i.photoReady)throw Error("Recipe photo required");await duplicate(i);i.state="publishing";save();try{if(typeof publish!=="function")throw Error("Publisher unavailable");i.publication=await publish(structuredClone(i));i.state="published";save();}catch{i.state="attention";i.problem="Yayın sonucu kontrol edilmeli";save();throw Error("Publication needs reconciliation");}return structuredClone(i);})
 };
}


