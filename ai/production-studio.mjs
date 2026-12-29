import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {titleKey} from "./production-catalog.mjs";
import {validateChatPackage,validateRecipeDraft} from "./production-chat-package.mjs";
import {PARTNER_KINDS,partnerPrompt,automaticPartnerAction} from "./runway-client.mjs";
const archivedKinds=["veo","veo-fast",...PARTNER_KINDS];
import {validateMasterPrompt} from "./video-master-prompt.mjs";

// Never persist raw provider messages, requests, prompts, or credentials.
export function previewErrorCode(error){
 const message=typeof error?.message==="string"?error.message:"";
 if([400,403].includes(error?.status)&&/organi[sz]ation.{0,80}verif|verif.{0,80}organi[sz]ation/i.test(message))return "OPENAI_ORGANIZATION_VERIFICATION_REQUIRED";
 if(["billing_hard_limit_reached","insufficient_quota","billing_not_active"].includes(error?.code))return "OPENAI_BILLING_OR_QUOTA";
 if(error?.name==="APIConnectionTimeoutError")return "OPENAI_TIMEOUT";
 if(error?.name==="APIConnectionError")return "OPENAI_CONNECTION_ERROR";
 if([400,401,403,404,408,409,422,429,500,502,503,504].includes(error?.status))return "OPENAI_HTTP_"+error.status;
 if(["EACCES","EPERM","ENOSPC","EROFS","ENOENT","EEXIST"].includes(error?.code))return "PHOTO_FILE_"+error.code;
 if(message==="Image model not configured")return "IMAGE_MODEL_NOT_CONFIGURED";
 if(message==="Photo generation did not return image bytes")return "IMAGE_BYTES_MISSING";
 if(message==="Invalid photo"||message==="Invalid photo identity")return "IMAGE_INVALID";
 if(message==="Preview editor unavailable"||message==="Preview photo unavailable")return "PREVIEW_NOT_CONFIGURED";
 return "PREVIEW_UNKNOWN_ERROR";
}

export function createProductionStudio({file,queue,recipeClient,selectDishes,makePrompt,checkDuplicate,snapshotDuplicateCheck,publish,generatePhoto,describeDishes,previewEnabled=false,chatMode=false,savePhoto,photoPath,videoMedia,archiveDownload,strictVideoPrompt=false,veoConfigured=()=>false,veoNewAllowed=true,partnerConfigured=()=>false,framePath,saveFrame,clock=()=>new Date()}){
 let data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{batches:[]};
 let busy=false;
 for(const i of data.batches.flatMap(b=>b.items)){if(["preparing","publishing"].includes(i.state)){i.state="attention";save();}if(i.previewState==="preparing"){i.previewState="attention";save();}}
 // Old versions did not persist photo errors. Do not restart their failed queue automatically.
 if(!chatMode&&!data.previewBlock){
  const previous=[...data.batches].reverse().find(b=>b.items.some(i=>i.state==="proposed"&&i.previewState==="attention"&&!i.photoReady));
  if(previous)blockPreviews(previous,"PREVIOUS_PREVIEW_FAILURE");
 }
 function save(){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+"."+randomUUID();fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:"wx"});fs.renameSync(tmp,file);}
 const key=titleKey;
 const day=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).format(clock());
 const terminalStates=new Set(["published","video_approved","rejected"]);
 const archiveAt=(i,b,j)=>{if(!terminalStates.has(i.state))return null;const values=[i.completedAt,j?.state==="succeeded"?j.updatedAt:null,i.approvedAt,b.date+"T00:00:00+05:00"];for(const v of values){const ms=Date.parse(v);if(Number.isFinite(ms))return new Date(ms+86400000).toISOString();}return null;};
 const markCompleted=(i,state)=>{i.state=state;i.completedAt=clock().toISOString();};
 function mediaStatus(i){try{return videoMedia?.status?.(i.id)||{video:Boolean(i.localVideo),cover:Boolean(i.localVideo)};}catch{return {video:false,cover:false};}}
 async function archiveForApproval(i,{requireArchive=false}={}){
  if(i.videoCancelled)return;
  if(!archiveDownload&&!requireArchive)return; // legacy non-media fixtures
  if(!videoMedia)throw Error("Video archive required");
  try{
   const present=mediaStatus(i);
   if(present.video&&present.cover){if(!i.localVideo){i.localVideo=true;save();}return;}
   if(present.video&&!present.cover&&videoMedia.recoverCover){await videoMedia.recoverCover(i.id);}
   else{
    if(present.cover||i.videoProvider==="gemini"||!i.videoUrl||!archiveDownload)throw Error("Video archive required");
    await videoMedia.store(i.id,await archiveDownload(i.videoUrl));
   }
   i.localVideo=true;save();
  }catch{throw Error("Video archive required");}
 }
 function reelsCaption(i){
  const d=i.draft;
  if(!d||typeof d.socialTitle!=="string"||typeof d.socialDescription!=="string"||!d.socialTitle.trim()||!d.socialDescription.trim()||!Array.isArray(d.hashtags)||d.hashtags.length!==5||!d.hashtags.every(t=>typeof t==="string"&&/^#[\p{L}\p{N}_]+$/u.test(t))||new Set(d.hashtags.map(t=>t.toLowerCase())).size!==5)return null;
  return [d.socialTitle.trim(),d.socialDescription.trim(),d.hashtags.join(" ")].join("\n\n");
 }
 const find=id=>{const item=data.batches.flatMap(b=>b.items).find(i=>i.id===id);if(!item)throw Error("Unknown item");return item;};
 async function locked(fn){if(busy)throw Error("Studio busy");busy=true;try{return await fn();}finally{busy=false;}}
 function normalizePreview(value){
  if(!value||!["description","ingredients","regionalNote"].every(k=>typeof value[k]==="string"&&value[k].trim()&&value[k].length<=1000))return null;
  return Object.fromEntries(["description","ingredients","regionalNote"].map(k=>[k,value[k].trim()]));
 }
 function blockPreviews(batch,code){
  data.previewBlock={date:batch.date,code,at:clock().toISOString()};
  for(const i of batch.items){
   if(i.state==="proposed"&&(!i.preview||!i.photoReady)){
    i.previewState="attention";i.previewFailureCode=code;i.problem="Fotoğraf/önizleme kuyruğu durduruldu: "+code;
   }
  }
  save();
 }
 function queuePreviews(batch,retry=false){
  let changed=false;
  if(data.previewBlock){
   if(!retry){
    for(const i of batch.items)if(i.state==="proposed"&&(!i.preview||!i.photoReady)&&i.previewState!=="attention"){i.previewState="attention";i.previewFailureCode=data.previewBlock.code;i.problem="Fotoğraf/önizleme kuyruğu durduruldu: "+data.previewBlock.code;changed=true;}
    if(changed)save();return;
   }
   delete data.previewBlock;changed=true;
  }
  for(const i of batch.items){
   if(i.state!=="proposed")continue;
   if(i.preview&&i.photoReady){if(i.previewState!=="ready"){i.previewState="ready";changed=true;}continue;}
   if(!i.previewState||(retry&&i.previewState==="attention")){i.previewState="queued";delete i.previewFailureCode;if(i.problem?.startsWith("Fotoğraf/önizleme kuyruğu"))delete i.problem;changed=true;}
  }if(changed)save();
 }
 async function previewTick(){
  if(chatMode)return;
  if(previewEnabled){const batch=data.batches.find(b=>b.date===day());if(batch)queuePreviews(batch);}
  if(data.previewBlock)return;
  const batch=data.batches.find(b=>b.items.some(i=>i.state==="proposed"&&i.previewState==="queued"));if(!batch)return;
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
 const editable=i=>!i.publication&&i.problem!=="Yayın sonucu kontrol edilmeli"&&["proposed","review","attention","gemini","recipe_review"].includes(i.state);
 const chooseVideo=i=>editable(i)&&(i.state==="proposed"&&!i.videoCancelled||i.state==="recipe_review"&&i.videoCancelled);
 const activeJob=i=>queue.list().find(j=>j.id===i.jobId&&["queued","submitting","submitted","running","uncertain"].includes(j.state));
 function startVideo(i,kind,state,prompt){
  const before=structuredClone(data);
  let retired;
  try{
   if(i.videoCancelled){
    if(activeJob(i))throw Error("Video already submitted");
    const present=mediaStatus(i);
    if(i.localVideo||present.video||present.cover){retired=videoMedia?.retire?.(i.id);if(!retired)throw Error("Video archive required");}
    if(i.approvedAt||i.jobId||i.videoUrl||retired){i.previousAttempts??=[];i.previousAttempts.push({provider:i.videoProvider,jobId:i.jobId,day:i.submissionDay,videoUrl:i.videoUrl,archive:retired?.id,instagramPublishedAt:i.instagramPublishedAt});}
    for(const k of ["jobId","videoUrl","submissionDay","localVideo","problem","partnerArchiveRecovery","reviewNotifiedAt","reviewNotificationAttemptAt","instagramPublishedAt","providerPrompt","videoCancelled"])delete i[k];
   }
   if(prompt)i.providerPrompt=prompt;
   i.approvedAt=clock().toISOString();i.videoProvider=kind;i.state=state;save();return structuredClone(i);
  }catch(e){data=before;retired?.rollback();throw e;}
 }
 return {
 list:()=>structuredClone(data),
 partnerConfigured,
 veoConfigured:(kind="veo")=>veoConfigured(kind),
 adminList:()=>{
  const jobs=new Map(queue.list().map(j=>[j.id,j])),now=clock().getTime();
  const view=structuredClone(data);
  view.batches=view.batches.map(b=>({...b,items:b.items.flatMap(i=>{const expires=archiveAt(i,b,jobs.get(i.jobId));if(expires&&Date.parse(expires)<=now)return [];const available=mediaStatus(i);delete i.previousDraft;return [{...i,providerActionDefaults:Object.fromEntries(PARTNER_KINDS.map(kind=>[kind,automaticPartnerAction(i,kind)])),archiveAt:expires,mediaAvailable:available.video&&available.cover,reelsCaption:reelsCaption(i)}];})})).filter(b=>b.items.length);
  // Superseded/replaced proposals remain server-side history, not active Admin data.
  delete view.supersededBatches;return view;
 },
 videoArchive:({page=1,provider="all",query=""}={})=>{
  const allowed=new Set(["all","seedance","gemini","veo","veo-fast","omni","runway","unknown"]);
  if(!allowed.has(provider)||typeof query!=="string"||query.length>100||!Number.isSafeInteger(page)||page<1)throw Error("Invalid video archive filter");
  const jobs=new Map(queue.list().map(j=>[j.id,j])),needle=key(query),size=12;
  const rows=data.batches.flatMap(b=>b.items.flatMap(i=>{
   if(i.videoCancelled||i.state==="rejected")return [];
   const j=jobs.get(i.jobId);
   let videoUrl=null;
   try{const u=new URL(i.videoUrl);if(u.protocol==="https:"&&!u.username&&!u.password)videoUrl=u.href;}catch{}
   if(!i.localVideo&&!videoUrl&&j?.state!=="succeeded")return [];
   const kind=i.videoProvider||j?.provider||(videoUrl?"seedance":"unknown");
   if(provider!=="all"&&provider!==kind)return [];
   if(needle&&!key([i.dish,i.country,b.date].join(" ")).includes(needle))return [];
   return [{i,videoUrl,kind,date:b.date,at:i.completedAt||j?.updatedAt||i.approvedAt||b.date}];
  })).sort((a,b)=>String(b.at).localeCompare(String(a.at))||String(a.i.id).localeCompare(String(b.i.id)));
  const total=rows.length,pages=Math.max(1,Math.ceil(total/size)),current=Math.min(page,pages);
  return {total,page:current,pages,items:rows.slice((current-1)*size,current*size).map(({i,videoUrl,kind,date})=>{
   const present=mediaStatus(i),localVideo=Boolean(i.localVideo&&present.video);
   return {id:i.id,dish:i.dish||"Adsız yemek",country:i.country||"",date,state:i.state,videoProvider:kind,localVideo,mediaAvailable:localVideo&&present.cover,videoUrl,recipeId:typeof i.publication?.recipeId==="string"?i.publication.recipeId:null,reelsCaption:reelsCaption(i),instagramPublishedAt:i.instagramPublishedAt||null};
  })};
 },
 progress:(visibleOnly=false)=>{
  const jobs=new Map(queue.list().map(j=>[j.id,j]));
  return {items:data.batches.flatMap(b=>b.items.flatMap(i=>{
   const j=jobs.get(i.jobId);const expires=archiveAt(i,b,j);if(visibleOnly&&expires&&Date.parse(expires)<=clock().getTime())return [];
   return [{id:i.id,state:i.state,provider:i.videoProvider||null,jobState:j?.state||null,startedAt:j?.createdAt||i.approvedAt||null,lastUpdateAt:j?.updatedAt||null,attempts:(i.previousAttempts||[]).length+(i.jobId?1:0),retryAllowed:["review","attention"].includes(i.state)&&!!i.approvedAt&&!i.publication&&!i.videoCancelled&&(!j||["succeeded","failed","cancelled"].includes(j.state))}];
  }))};
 },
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
 if(chatMode)throw Error("ChatGPT package required");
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
 importChatPackage:input=>locked(async()=>{
 if(!chatMode)throw Error("ChatGPT package mode disabled");
 const items=validateChatPackage(input),date=day();
 const existing=data.batches.find(b=>b.date===date),append=input.appendToDay===true;
 if(append&&input.replaceUnapproved===true)throw Error("Different daily batch");
 if(!append&&existing?.items.some(i=>i.approvedAt||!["proposed","rejected"].includes(i.state)))throw Error("Batch already approved");
 // Retrying a partially uploaded appended package must not replace previously approved items.
 if(append&&existing){
  const matched=items.map(item=>existing.items.find(i=>key(i.dish)===key(item.dish)&&key(i.country)===key(item.country)));
  if(matched.some(Boolean)){
   if(!matched.every((i,n)=>i&&i.state==="proposed"&&!i.approvedAt&&i.chatPackage&&i.photoFile===items[n].photoFile&&JSON.stringify(i.draft)===JSON.stringify(items[n].draft)&&i.videoPrompt===items[n].videoPrompt&&i.runwayFrameFile===items[n].runwayFrameFile&&JSON.stringify(i.providerActions)===JSON.stringify(items[n].providerActions)))throw Error("Duplicate ChatGPT package title");
   return {date,items:matched.map(i=>({id:i.id,photoFile:i.photoFile,photoReady:i.photoReady,runwayFrameFile:i.runwayFrameFile,runwayFrameReady:i.runwayFrameReady}))};
  }
 }
 const history=[...data.batches.filter(b=>append||b!==existing),...(data.supersededBatches||[])];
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
  prepared.push({...item,id:previous?.id||randomUUID(),state:previous?.state==="rejected"?"rejected":"proposed",photoReady:Boolean(previous?.photoReady),runwayFrameReady:Boolean(previous?.runwayFrameReady),previewState:previous?.photoReady?"ready":"awaiting_upload",chatPackage:true});
 }
 if(existing&&append){existing.items.push(...prepared);delete existing.notifiedAt;delete existing.notificationAttemptAt;}else if(existing){
  const same=existing.items.length===prepared.length&&prepared.every(i=>existing.items.some(o=>o.id===i.id));
  if(!same&&!input.replaceUnapproved)throw Error("Different daily batch");
  if(!same){
   data.supersededBatches??=[];
   data.supersededBatches.push({date:existing.date,items:existing.items.filter(o=>!prepared.some(i=>i.id===o.id))});
  }
  existing.items=prepared;
 }else data.batches.push({date,items:prepared});
 delete data.previewBlock;save();
 return {date,items:prepared.map(i=>({id:i.id,photoFile:i.photoFile,photoReady:i.photoReady,runwayFrameFile:i.runwayFrameFile,runwayFrameReady:i.runwayFrameReady}))};
 }),
 // Import the whole approved package under one lock. No partial batch is visible.
 importBridgePackage:({payload,photos,commit})=>locked(async()=>{
  if(!chatMode)throw Error("ChatGPT package mode disabled");
  if(!/^[a-f0-9]{40}$/.test(commit)||payload?.date!==day())throw Error("Invalid bridge identity");
  const existing=data.batches.find(b=>b.date===payload.date),append=payload.appendToDay===true;
  if(existing?.bridgeCommit===commit||existing?.bridgeCommits?.includes(commit))return {date:existing.date,alreadyImported:true};
  if(append&&payload.replaceUnapproved===true)throw Error("Different daily batch");
  if(!append&&existing?.items.some(i=>i.approvedAt||!["proposed","rejected"].includes(i.state)))throw Error("Batch already approved");
  const items=validateChatPackage(payload);
  const expectedFiles=items.flatMap(i=>[i.photoFile,...(i.runwayFrameFile?[i.runwayFrameFile]:[])]);
  if(!(photos instanceof Map)||photos.size!==expectedFiles.length||!expectedFiles.every(name=>Buffer.isBuffer(photos.get(name))))throw Error("Invalid bridge photo set");
  if(typeof savePhoto!=="function"||typeof photoPath!=="function")throw Error("Preview unavailable");
  const history=[...data.batches.filter(b=>append||b!==existing),...(data.supersededBatches||[])];
  const oldKeys=new Set(history.flatMap(b=>b.items.flatMap(i=>[i.dish,i.draft?.["Türkçe Ad"]].map(key).filter(Boolean))));
  const incoming=new Set(),snapshot=typeof snapshotDuplicateCheck==="function"?await snapshotDuplicateCheck():checkDuplicate;
  if(typeof snapshot!=="function")throw Error("Catalog unavailable");
  const prepared=[];
  for(const item of items){
   const keys=[key(item.dish),key(item.draft["Türkçe Ad"])].filter(Boolean);
   if(keys.some(k=>incoming.has(k)||oldKeys.has(k)))throw Error("Duplicate ChatGPT package title");
   if(await snapshot(item)!==false)throw Error("Duplicate or unverified catalog");
   keys.forEach(k=>incoming.add(k));
   if(existing?.items.some(i=>key(i.dish)===key(item.dish)&&key(i.country)===key(item.country)&&i.state==="rejected"))throw Error("Previously rejected dish");
   prepared.push({...item,id:randomUUID(),state:"proposed",photoReady:true,previewState:"ready",chatPackage:true});
  }
  const same=existing?.items.length===prepared.length&&prepared.every(i=>existing.items.some(o=>key(o.dish)===key(i.dish)&&key(o.country)===key(i.country)));
  if(existing&&!append&&!same&&payload.replaceUnapproved!==true)throw Error("Different daily batch");
  const before=structuredClone(data),created=[];
  try{
   for(const item of prepared){
    const file=photoPath(item.id);
    if(fs.existsSync(file))throw Error("Photo identity collision");
    created.push(file);
    await savePhoto(item.id,photos.get(item.photoFile));
    if(!fs.existsSync(file))throw Error("Photo save failed");
    if(item.runwayFrameFile){
     if(typeof saveFrame!=="function"||typeof framePath!=="function")throw Error("Runway frame required");
     const target=framePath(item.id);if(fs.existsSync(target))throw Error("Photo identity collision");
     created.push(target);await saveFrame(item.id,photos.get(item.runwayFrameFile));
     if(!fs.existsSync(target))throw Error("Photo save failed");item.runwayFrameReady=true;
    }
   }
   if(existing&&append){
    existing.bridgeCommits=[...new Set([...(existing.bridgeCommits||[]),existing.bridgeCommit].filter(Boolean))];existing.items.push(...prepared);existing.bridgeCommit=commit;delete existing.notifiedAt;delete existing.notificationAttemptAt;
   }else if(existing){
    const superseded=existing.items.filter(o=>!prepared.some(i=>key(i.dish)===key(o.dish)&&key(i.country)===key(o.country)));
    if(superseded.length){data.supersededBatches??=[];data.supersededBatches.push({date:existing.date,items:superseded});}
    Object.assign(existing,{items:prepared,bridgeCommit:commit});delete existing.notifiedAt;delete existing.notificationAttemptAt;
   }else data.batches.push({date:payload.date,items:prepared,bridgeCommit:commit});
   delete data.previewBlock;save();
  }catch(error){data=before;for(const file of created)try{fs.rmSync(file,{force:true});}catch{}throw error;}
  return {date:payload.date,items:prepared.map(i=>({id:i.id,photoReady:true}))};
 }),
 queuePreviews:date=>locked(async()=>{if(chatMode)throw Error("ChatGPT package required");const batch=data.batches.find(b=>b.date===date);if(!batch)throw Error("Batch not found");if(typeof generatePhoto!=="function"||typeof describeDishes!=="function")throw Error("Preview unavailable");queuePreviews(batch,true);return structuredClone(batch);}),
 approveDish:id=>locked(async()=>{const i=find(id);if(!chooseVideo(i))throw Error("Not proposed");if((previewEnabled||chatMode)&&(!i.preview||!i.photoReady))throw Error("Preview required");if(chatMode&&(!i.chatPackage||!i.draft||!i.videoPrompt))throw Error("ChatGPT package required");if(chatMode&&strictVideoPrompt)validateMasterPrompt(i.videoPrompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});await duplicate(i);return startVideo(i,"seedance","approved");}),
 setVideoPrompts:payload=>locked(async()=>{
  if(payload?.version!==1||!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)||!Array.isArray(payload.items)||payload.items.length!==9)throw Error("Invalid prompt correction package");
  const batch=data.batches.find(b=>b.date===payload.date);
  if(!batch||batch.items.length!==9)throw Error("Invalid prompt correction batch");
  const used=new Set(),changes=[],skipped=[];
  for(const correction of payload.items){
   const i=batch.items.find(x=>x.dish===correction.dish&&x.countryCode===correction.countryCode);
   if(!i||used.has(i.id)||!i.chatPackage)throw Error("Invalid prompt correction identity");
   used.add(i.id);validateMasterPrompt(correction.videoPrompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});
   if(["proposed","review","attention","gemini"].includes(i.state)&&!i.publication&&!i.videoCancelled&&!i.localVideo)changes.push([i,correction.videoPrompt]);else skipped.push(i.dish);
  }
  const before=structuredClone(data);
  try{for(const [i,prompt] of changes){i.videoPrompt=prompt;delete i.providerActions;}save();}
  catch(error){data=before;throw error;}
  return {updated:changes.length,skipped};
 }),
 setVideoPrompt:(id,prompt)=>locked(async()=>{
  const i=find(id);if(!editable(i))throw Error("Cannot change prompt");
  validateMasterPrompt(prompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});i.videoPrompt=prompt;delete i.providerActions;save();return structuredClone(i);
 }),
 attachRunwayFrame:(id,bytes)=>locked(async()=>{
  const i=find(id);if(!chooseVideo(i)||!saveFrame)throw Error("Not proposed");
  await saveFrame(id,bytes);i.runwayFrameReady=true;save();return structuredClone(i);
 }),
 approvePartner:(id,kind,action)=>locked(async()=>{
  if(!PARTNER_KINDS.includes(kind)||!partnerConfigured(kind))throw Error("Partner not configured");
  const i=find(id);if(!chatMode||!chooseVideo(i)||!i.draft||!i.photoReady||!i.chatPackage)throw Error("Not proposed");
  validateMasterPrompt(i.videoPrompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});
  if(kind==="runway"&&(!framePath||!i.runwayFrameReady||!fs.existsSync(framePath(id))))throw Error("Runway frame required");
  const prompt=partnerPrompt(i,kind,action===undefined?automaticPartnerAction(i,kind):action);await duplicate(i);
  return startVideo(i,kind,"approved",prompt);
 }),
 approveVeo:(id,kind="veo")=>locked(async()=>{
  if(!veoNewAllowed||!["veo","veo-fast"].includes(kind)||!veoConfigured(kind))throw Error("Veo not configured");
  const i=find(id);if(!chatMode||!chooseVideo(i)||!i.draft||!i.photoReady||!i.chatPackage)throw Error("Not proposed");
  validateMasterPrompt(i.videoPrompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});await duplicate(i);
  return startVideo(i,kind,"approved");
 }),
 approveGemini:id=>locked(async()=>{
  const i=find(id);if(!chatMode||!chooseVideo(i)||!i.draft||!i.photoReady||!i.chatPackage)throw Error("Not proposed");
  validateMasterPrompt(i.videoPrompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});
  await duplicate(i);return startVideo(i,"gemini","gemini");
 }),
 attachVideo:(id,bytes)=>locked(async()=>{
  const i=find(id),final=["published","video_approved"].includes(i.state);
  const recovery=i.state==="attention"&&PARTNER_KINDS.includes(i.videoProvider)&&queue.list().some(j=>j.id===i.jobId&&j.state==="succeeded"&&j.problem==="PARTNER_ARCHIVE_FAILED");
  if(!videoMedia||(!recovery&&!["gemini","review","published","video_approved"].includes(i.state))||i.videoCancelled)throw Error("Video upload not available");
  const present=mediaStatus(i);if(present.video||present.cover)throw Error("Video upload not available");
  await videoMedia.store(id,bytes);i.localVideo=true;if(recovery){delete i.problem;delete i.partnerArchiveRecovery;}if(!final)i.state="review";save();return structuredClone(i);
 }),
 markInstagramPublished:(id,published)=>locked(async()=>{
  const i=find(id);
  if(typeof published!=="boolean"||!["review","published","video_approved"].includes(i.state)||i.videoCancelled||(!i.localVideo&&!i.videoUrl))throw Error("Instagram mark unavailable");
  if(published){if(!i.instagramPublishedAt){i.instagramPublishedAt=clock().toISOString();save();}}
  else if(i.instagramPublishedAt){delete i.instagramPublishedAt;save();}
  return {id:i.id,instagramPublishedAt:i.instagramPublishedAt||null};
 }),
 archiveVideo:id=>locked(async()=>{
  const i=find(id);if(!["review","published","video_approved"].includes(i.state)||i.videoCancelled)throw Error("Video archive required");
  await archiveForApproval(i,{requireArchive:true});return {id:i.id,localVideo:i.localVideo};
 }),
 localVideoFile:(id,cover=false)=>{const i=find(id);if(!videoMedia||!i.localVideo||i.videoCancelled||i.state==="rejected"||!mediaStatus(i)[cover?"cover":"video"])throw Error("Video unavailable");return cover?videoMedia.coverPath(id):videoMedia.videoPath(id);},
 cancelPart:(id,part)=>locked(async()=>{
  const i=find(id);if(!["proposed","approved","attention","review","gemini","video","recipe_review"].includes(i.state)||i.publication||i.problem==="Yayın sonucu kontrol edilmeli"||!["recipe","photo","video","all"].includes(part))throw Error("Cannot cancel");
  if(part==="recipe"){i.recipeCancelled=true;save();return structuredClone(i);}
  if(part==="photo"){
   if(!chatMode||!editable(i)||activeJob(i)||!i.photoReady)throw Error("Cannot cancel");
   i.photoReady=false;i.photoCancelled=true;i.previewState="awaiting_upload";save();return structuredClone(i);
  }
  const j=activeJob(i);if(j?.state==="queued")queue.cancel(i.jobId);else if(j)throw Error("Video already submitted");
  i.videoCancelled=true;
  if(part==="all"){i.recipeCancelled=true;markCompleted(i,"rejected");}else{i.state="recipe_review";}
  save();return structuredClone(i);
 }),
 restoreRecipe:(id,raw)=>locked(async()=>{
  const i=find(id);if(!chatMode||!i.chatPackage||!editable(i)||!i.recipeCancelled||activeJob(i))throw Error("Recipe editing unavailable");
  const draft=validateRecipeDraft(i,raw);
  if(draft["Tür"]!==i.draft?.["Tür"])throw Error("Invalid ChatGPT package recipe");
  const before=structuredClone(data);
  try{i.previousDraft=i.draft;i.draft=draft;i.recipeCancelled=false;i.preview={description:draft["Türkçe Açıklama"].slice(0,1000),ingredients:draft["Malzemeler"].slice(0,1000),regionalNote:draft["Kültür/Köken"].slice(0,1000)};save();return structuredClone(i);}catch(e){data=before;throw e;}
 }),
 retryVideo:id=>locked(async()=>{
  const i=find(id);if(!["review","attention"].includes(i.state)||i.publication||i.videoCancelled||i.videoProvider==="gemini"||!i.approvedAt)throw Error("Cannot retry video");
  if(PARTNER_KINDS.includes(i.videoProvider)&&!partnerConfigured(i.videoProvider))throw Error("Partner not configured");
  if(["veo","veo-fast"].includes(i.videoProvider)&&!veoConfigured(i.videoProvider))throw Error("Veo not configured");
  const old=queue.list().find(x=>x.id===i.jobId);if(old&& !["succeeded","failed","cancelled"].includes(old.state))throw Error("Video already submitted");
  validateMasterPrompt(i.videoPrompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});
  const before=structuredClone(data),retired=i.localVideo?videoMedia?.retire?.(i.id):null;
  if(i.localVideo&&!retired)throw Error("Video archive required");
  try{
   i.previousAttempts??=[];if(i.jobId||i.submissionDay||retired)i.previousAttempts.push({jobId:i.jobId,day:i.submissionDay,videoUrl:i.videoUrl,archive:retired?.id});
   delete i.partnerArchiveRecovery;delete i.jobId;delete i.videoUrl;delete i.submissionDay;delete i.problem;delete i.reviewNotifiedAt;delete i.reviewNotificationAttemptAt;delete i.localVideo;i.videoProvider=archivedKinds.includes(i.videoProvider)?i.videoProvider:"seedance";i.state="approved";save();return structuredClone(i);
  }catch(e){data=before;retired?.rollback();throw e;}
 }),
 retryGemini:id=>locked(async()=>{
  const i=find(id);if(i.videoProvider!=="gemini"||!["review","attention"].includes(i.state)||i.publication||i.videoCancelled||!i.approvedAt)throw Error("Cannot retry video");
  validateMasterPrompt(i.videoPrompt,{photoRequired:true,shootingV3:i.kitchenStandard===3});
  const before=structuredClone(data),retired=i.localVideo?videoMedia?.retire?.(i.id):null;
  if(i.localVideo&&!retired)throw Error("Video archive required");
  try{
   i.previousAttempts??=[];i.previousAttempts.push({provider:"gemini",archive:retired?.id,day:day()});
   delete i.localVideo;delete i.videoUrl;delete i.problem;delete i.reviewNotifiedAt;delete i.reviewNotificationAttemptAt;i.state="gemini";save();return structuredClone(i);
  }catch(e){data=before;retired?.rollback();throw e;}
 }),
 reject:id=>locked(async()=>{const i=find(id);if(!["proposed","review"].includes(i.state))throw Error("Cannot reject");markCompleted(i,"rejected");i.recipeCancelled=true;i.videoCancelled=true;save();}),
 tick:()=>locked(async()=>{for(const i of data.batches.flatMap(b=>b.items)){
 if(i.state==="approved"){i.state="preparing";save();try{await duplicate(i);if(chatMode){if(!i.chatPackage||!i.draft||!i.videoPrompt||!i.photoReady)throw Error("ChatGPT package required");}else{i.draft=await recipeClient.generate({dish:i.dish,country:i.country,language:"tr"});}await duplicate(i);if(!chatMode&&generatePhoto&&!i.photoReady){try{await generatePhoto(i);i.photoReady=true;}catch{i.photoReady=false;}save();}const prompt=PARTNER_KINDS.includes(i.videoProvider)?i.providerPrompt:chatMode?i.videoPrompt:await makePrompt(i);i.jobId=queue.enqueue(prompt,archivedKinds.includes(i.videoProvider)?{referenceId:i.id,provider:i.videoProvider}:photoPath&&i.photoReady?{referenceId:i.id}:undefined).id;i.state="video";save();}catch{i.state="attention";i.problem="Tarif veya video hazırlığı tamamlanamadı";save();}}
 if(i.state==="video"){let j=queue.list().find(j=>j.id===i.jobId);if(!j){i.state="attention";save();continue;}try{if(j.state==="queued"){i.submissionDay=day();save();j=await queue.submit(j.id);if(j.problem==="VIDEO_PREFLIGHT_FAILED"){delete i.submissionDay;save();}}else if(["submitted","running"].includes(j.state))j=await queue.refresh(j.id);}catch{continue;}if(j.state==="succeeded"&&archivedKinds.includes(i.videoProvider)&&j.archived&&mediaStatus(i).video&&mediaStatus(i).cover){i.localVideo=true;i.state="review";save();}else if(j.state==="succeeded"&&typeof j.videoUrl==="string"&&j.videoUrl.startsWith("https://")){i.videoUrl=j.videoUrl;i.state="review";save();}else if(["failed","uncertain","cancelled","succeeded"].includes(j.state)){i.state="attention";if(j.problem==="PARTNER_ARCHIVE_FAILED"){i.problem="Video üretildi, otomatik arşivlenemedi. Runway hesabından MP4 indirip yükleyin; tekrar ücretli üretim başlatmayın.";i.partnerArchiveRecovery=true;}else if(archivedKinds.includes(i.videoProvider))i.problem=j.problem==="VEO_ARCHIVE_FAILED"?"Video arşivlenemedi veya format geçersiz":"Video üretimi tamamlanamadı; tekrar başlatmadan önce kontrol edin";save();}}
 }await previewTick();}),
 photoFile:id=>{const i=find(id);if(!i.photoReady||!photoPath)throw Error("Photo unavailable");return photoPath(id);},
 attachPhoto:(id,buffer)=>locked(async()=>{
  const i=find(id);if(!editable(i)||activeJob(i)||i.photoReady||!savePhoto)throw Error("Photo upload not available");
  const before=structuredClone(data),filename=photoPath?.(id);let backup;
  if(filename&&fs.existsSync(filename)){if(!i.photoCancelled)throw Error("Photo upload not available");backup=filename+".previous-"+randomUUID();fs.renameSync(filename,backup);}
  try{await savePhoto(id,buffer);i.photoReady=true;delete i.photoCancelled;if(i.preview)i.previewState="ready";delete i.previewFailureCode;if(i.problem?.startsWith("Fotoğraf/önizleme kuyruğu"))delete i.problem;save();return structuredClone(i);}
  catch(e){data=before;if(backup){fs.rmSync(filename,{force:true});fs.renameSync(backup,filename);}throw e;}
 }),
 approveVideo:id=>locked(async()=>{const i=find(id);if(!["review","recipe_review"].includes(i.state))throw Error("Video not ready");if(i.recipeCancelled){if(i.state!=="review"||i.videoCancelled)throw Error("Video not ready");await archiveForApproval(i);markCompleted(i,"video_approved");save();return structuredClone(i);}if(!i.draft)throw Error("Recipe draft required");if(photoPath&&!i.photoReady)throw Error("Recipe photo required");await duplicate(i);await archiveForApproval(i);i.state="publishing";save();try{if(typeof publish!=="function")throw Error("Publisher unavailable");i.publication=await publish(structuredClone(i));markCompleted(i,"published");save();}catch{i.state="attention";i.problem="Yayın sonucu kontrol edilmeli";save();throw Error("Publication needs reconciliation");}return structuredClone(i);})
 };
}


