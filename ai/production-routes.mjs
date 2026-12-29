import fs from "node:fs";
// Only allow predefined error labels/statuses through. Never expose provider payloads,
 // prompts, file contents, credentials, or arbitrary upstream exception messages.
export function productionErrorCode(error){
 const labels=new Map([["Studio busy","STUDIO_BUSY"],["Invalid menu","INVALID_MENU"],["Not enough unique dishes","INSUFFICIENT_NEW_DISHES"],["Catalog unavailable","CATALOG_UNAVAILABLE"],["Duplicate or unverified catalog","DUPLICATE_OR_UNVERIFIED_CATALOG"],["Seven video limit","VIDEO_LIMIT"],["Video not ready","VIDEO_NOT_READY"],["Recipe photo required","PHOTO_REQUIRED"],["Publication needs reconciliation","PUBLICATION_RECONCILIATION"],["Not proposed","NOT_PROPOSED"],["ChatGPT package required","CHAT_PACKAGE_REQUIRED"],["Different daily batch","DIFFERENT_DAILY_BATCH"],["Batch already approved","BATCH_ALREADY_APPROVED"],["Invalid ChatGPT package","INVALID_CHAT_PACKAGE"],["Invalid ChatGPT package country","INVALID_CHAT_COUNTRY"],["Invalid ChatGPT package photo","INVALID_CHAT_PHOTO"],["Invalid ChatGPT package preview","INVALID_CHAT_PREVIEW"],["Invalid ChatGPT package recipe","INVALID_CHAT_RECIPE"],["Invalid ChatGPT package social copy","INVALID_CHAT_SOCIAL"],["Invalid ChatGPT package prompt","INVALID_CHAT_PROMPT"],["Previously rejected dish","PREVIOUSLY_REJECTED_DISH"],["ChatGPT package mode disabled","CHAT_MODE_DISABLED"],["Duplicate ChatGPT package title","DUPLICATE_CHAT_PACKAGE"],["Preview required","PREVIEW_REQUIRED"],["Preview unavailable","PREVIEW_UNAVAILABLE"]]);
 for(const [message,code] of [["Cannot cancel","CANCEL_UNAVAILABLE"],["Recipe editing unavailable","RECIPE_EDIT_UNAVAILABLE"],["Photo upload not available","PHOTO_UPLOAD_UNAVAILABLE"],["Instagram mark unavailable","INSTAGRAM_MARK_UNAVAILABLE"],["Invalid video archive filter","INVALID_VIDEO_ARCHIVE_FILTER"],["Veo not configured","VEO_NOT_CONFIGURED"],["Partner not configured","PARTNER_NOT_CONFIGURED"],["Provider prompt required","PROVIDER_PROMPT_REQUIRED"],["Provider prompt too long","PROVIDER_PROMPT_TOO_LONG"],["Runway frame required","RUNWAY_FRAME_REQUIRED"],["Runway frame must be vertical 9:16","RUNWAY_FRAME_FORMAT"],["Gemini video limit","GEMINI_LIMIT"],["Master video prompt required","MASTER_PROMPT_REQUIRED"],["Invalid video prompt length","PROMPT_LENGTH"],["Video already submitted","VIDEO_ALREADY_SUBMITTED"],["Video must be 8 seconds and 9:16","VIDEO_FORMAT"],["Video must be vertical 9:16","VIDEO_FORMAT"],["Invalid MP4","INVALID_MP4"],["Video archive required","VIDEO_ARCHIVE_REQUIRED"],["Video upload not available","VIDEO_UPLOAD_UNAVAILABLE"]])labels.set(message,code);
 if(labels.has(error?.message))return labels.get(error.message);
 if(error?.name==="APIConnectionTimeoutError")return "PROVIDER_TIMEOUT";
 if(error?.name==="APIConnectionError")return "PROVIDER_CONNECTION";
 if([400,401,403,404,408,409,422,429,500,502,503,504].includes(error?.status))return "PROVIDER_HTTP_"+error.status;
 if(error instanceof SyntaxError)return "INVALID_JSON";
 return "PRODUCTION_ERROR";
}
export function mountProductionRoutes(app,{studio,enabled=false,onError=()=>{},notify,photoUpload,videoUpload,exportBatch,chatMode=false,bridge,syncExcel,excelStatus}){
 const wrap=fn=>async(req,res)=>{try{res.setHeader("Cache-Control","private, no-store");res.json(await fn(req));}catch(error){const code=productionErrorCode(error);onError("Production operation blocked: "+code);res.status(409).json({error:"Production operation blocked",code});}};
 const base="/admin/ai/production";
 app.get(base,wrap(()=>({...studio.adminList(),enabled,chatMode,omniConfigured:studio.partnerConfigured?.("omni")===true,runwayConfigured:studio.partnerConfigured?.("runway")===true,veoConfigured:studio.veoConfigured?.("veo")===true,veoFastConfigured:studio.veoConfigured?.("veo-fast")===true,bridge:bridge?.status(),excelSync:excelStatus?.()})));
 app.get(base+"/progress",wrap(()=>studio.progress(true)));
 app.get(base+"/video-archive",wrap(req=>studio.videoArchive({page:req.query.page===undefined?1:Number(req.query.page),provider:req.query.provider??"all",query:req.query.q??""})));
 if(bridge)app.post(base+"/bridge/retry",wrap(()=>bridge.retry()));
 app.post(base+"/propose",wrap(()=>studio.propose()));
 app.post(base+"/chat-package",wrap(req=>studio.importChatPackage(req.body)));
 app.post(base+"/preview/:date",wrap(req=>studio.queuePreviews(req.params.date)));
 app.post(base+"/:id/approve-dish",wrap(req=>studio.approveDish(req.params.id)));
 app.post(base+"/correct-prompts",wrap(req=>studio.setVideoPrompts(req.body)));
 app.post(base+"/:id/prompt",wrap(req=>studio.setVideoPrompt(req.params.id,req.body?.prompt)));
 app.post(base+"/:id/approve-omni",wrap(req=>studio.approvePartner(req.params.id,"omni",req.body?.action)));
 app.post(base+"/:id/approve-runway",wrap(req=>studio.approvePartner(req.params.id,"runway",req.body?.action)));
 if(photoUpload)app.post(base+"/:id/runway-frame",photoUpload,wrap(req=>studio.attachRunwayFrame(req.params.id,req.file?.buffer)));
 app.post(base+"/:id/approve-veo-fast",wrap(req=>studio.approveVeo(req.params.id,"veo-fast")));
 app.post(base+"/:id/approve-veo",wrap(req=>studio.approveVeo(req.params.id)));
 app.post(base+"/:id/approve-gemini",wrap(req=>studio.approveGemini(req.params.id)));
 app.post(base+"/:id/retry-video",wrap(req=>studio.retryVideo(req.params.id)));
 app.post(base+"/:id/retry-gemini",wrap(req=>studio.retryGemini(req.params.id)));
 app.post(base+"/:id/recipe-draft",wrap(req=>studio.restoreRecipe(req.params.id,req.body?.draft)));
 app.post(base+"/:id/cancel-part",wrap(req=>studio.cancelPart(req.params.id,req.body?.part)));
 if(videoUpload)app.post(base+"/:id/video-upload",videoUpload,wrap(req=>studio.attachVideo(req.params.id,req.file?.buffer)));
 app.get(base+"/logo",(req,res)=>{res.setHeader("Cache-Control","private, no-store");res.attachment("Nili-Kitchen-AI.webp").send(fs.readFileSync(new URL("./assets/nili-video-logo.webp",import.meta.url)));});
 for(const [suffix,cover] of [["video-file",false],["cover",true]])app.get(base+"/:id/"+suffix,(req,res)=>{try{const file=studio.localVideoFile(req.params.id,cover);res.setHeader("Cache-Control","private, no-store");res.sendFile(file);}catch{res.sendStatus(404);}});
 app.post(base+"/:id/instagram-published",wrap(req=>studio.markInstagramPublished(req.params.id,req.body?.published)));
 app.post(base+"/:id/archive-video",wrap(req=>studio.archiveVideo(req.params.id)));
 app.post(base+"/:id/reject",wrap(req=>studio.reject(req.params.id)));
 app.post(base+"/:id/approve-video",wrap(req=>studio.approveVideo(req.params.id)));
 if(photoUpload) app.post(base+"/:id/photo",photoUpload,wrap(req=>studio.attachPhoto(req.params.id,req.file?.buffer)));
 app.get(base+"/:id/photo",(req,res)=>{try{
  const file=studio.photoFile(req.params.id);res.setHeader("Cache-Control","private, no-store");res.type("image/jpeg").send(fs.readFileSync(file));
 }catch{res.sendStatus(404);}});
 if(exportBatch)app.get(base+"/export/:date",(req,res)=>{try{
  const date=req.params.date;if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("Invalid date");
  res.setHeader("Cache-Control","private, no-store");res.attachment("Nili-Yeni-Tarif-"+date+".xlsx").send(exportBatch(date));
 }catch{res.sendStatus(404);}});
 let active=false;
 async function tick(){if(active||!enabled)return;active=true;try{
  const now=new Date();
  const hour=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Almaty",hour:"2-digit",hourCycle:"h23"}).format(now);
  const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty"}).format(now);
  if(!chatMode&&hour==="08"&&!studio.list().batches.some(b=>b.date===date)&&attemptedDate!==date){attemptedDate=date;try{await studio.propose();}catch(error){onError("Daily proposal blocked: "+productionErrorCode(error));}}
  if(bridge)await bridge.tick();
  if(notify)await studio.notifyPending(notify);
  await studio.tick();
  if(syncExcel)syncExcel();
  if(notify)await studio.notifyPending(notify);
 }catch{onError("Production scheduler blocked");}finally{active=false;}}
 let attemptedDate="";
 const timer=setInterval(tick,60000);timer.unref();
 return ()=>clearInterval(timer);
}

