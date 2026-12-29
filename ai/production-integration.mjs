import fs from "node:fs";
import {randomUUID} from "node:crypto";
import path from "node:path";
import {createRunway} from "./runway-client.mjs";
import {createVeo} from "./veo-client.mjs";
import {createVideoQueue} from "./video-queue.mjs";
import {createProductionStudio} from "./production-studio.mjs";
import {createProductionEditor} from "./production-editor.mjs";
import {createProductionContent} from "./production-content.mjs";
import {downloadProviderVideo} from "./public-recipe-video.mjs";
import {createProductionVideoMedia} from "./production-video-media.mjs";
import {createProductionBridge} from "./production-bridge.mjs";
import {createCatalogGuard} from "./production-catalog.mjs";
import {createProductionExcelSync} from "./production-excel-sync.mjs";
import {HEADERS,professionalRow} from "./professional-recipe.mjs";

export function createProductionIntegration({xlsx,sharp,client,model,imageModel,provider,privateDir,masterFile,catalogFiles,mediaDir,buildRecipe,readApproved,writeApproved,nextRecipeId,archiveDownload=downloadProviderVideo,previewEnabled=process.env.NILI_PRODUCTION_PREVIEW_PHOTOS==="true",chatMode=process.env.NILI_PRODUCTION_CHAT_MODE==="true",bridgeEnabled=process.env.NILI_PRODUCTION_BRIDGE_ENABLED==="true",bridgeRepo=process.env.NILI_PRODUCTION_BRIDGE_REPO,bridgeToken=process.env.NILI_PRODUCTION_BRIDGE_TOKEN,conversationUrl=process.env.NILI_PRODUCTION_CHAT_URL}){
 // Bridge mode can only import chat-approved files; it must never schedule paid OpenAI generation.
 chatMode=chatMode||bridgeEnabled;
 const guard=createCatalogGuard({masterFile,xlsx,files:catalogFiles});
 const content=createProductionContent({client,model,imageModel,sharp,privateDir:path.join(privateDir,"photos")});
 const videoMedia=createProductionVideoMedia(path.join(privateDir,"videos"));
 const veoOptions={enabled:process.env.NILI_VEO_ENABLED==="true",paidApproved:process.env.NILI_VEO_PAID_APPROVED==="true",project:process.env.NILI_VEO_PROJECT,sharp};
 const veo=createVeo(veoOptions),veoFast=createVeo({...veoOptions,variant:"fast"});
 const archiveVeo=async(id,bytes)=>{
  const status=videoMedia.status(id);
  if(status.video&&status.cover)return;
  if(status.video&&!status.cover){await videoMedia.recoverCover(id);return;}
  await videoMedia.store(id,bytes);
 };
 const opts={enabled:process.env.NILI_RUNWAY_ENABLED==="true",paidApproved:process.env.NILI_RUNWAY_PAID_APPROVED==="true",apiKey:process.env.NILI_RUNWAY_API_KEY,sharp};
 const omni=createRunway({...opts,kind:"omni"}),runway=createRunway({...opts,kind:"runway"});
 const frameDir=path.join(privateDir,"runway-frames");
 const framePath=id=>{if(!/^[0-9a-f-]{36}$/.test(id))throw Error("Invalid photo identity");return path.join(frameDir,id+".jpg");};
 const saveFrame=async(id,bytes)=>{
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>20*1024*1024)throw Error("Runway frame required");
  const {data,info}=await sharp(bytes,{limitInputPixels:25_000_000}).rotate().resize(720,1280,{fit:"inside",withoutEnlargement:true}).jpeg({quality:90}).toBuffer({resolveWithObject:true});
  if(info.width<360||info.height<640||Math.abs(info.width/info.height-9/16)>0.005||data.length>5*1024*1024)throw Error("Runway frame must be vertical 9:16");
  fs.mkdirSync(frameDir,{recursive:true,mode:0o700});const target=framePath(id),tmp=target+"."+randomUUID()+".tmp";
  try{fs.writeFileSync(tmp,data,{flag:"wx",mode:0o600});fs.renameSync(tmp,target);}finally{fs.rmSync(tmp,{force:true});}
 };
 const queue=createVideoQueue({omniProvider:omni,runwayProvider:runway,referenceFrame:id=>fs.readFileSync(framePath(id)),veoProvider:veo,veoFastProvider:veoFast,archiveVeo,file:path.join(privateDir,"production-video-queue.json"),provider,referencePhoto:id=>fs.readFileSync(content.photoPath(id))});
 const editor=createProductionEditor({client,model,history:guard.history});
 const studio=createProductionStudio({file:path.join(privateDir,"production-state.json"),queue,recipeClient:content,
  selectDishes:editor.selectDishes,makePrompt:editor.makePrompt,checkDuplicate:guard.checkDuplicate,snapshotDuplicateCheck:guard.snapshotDuplicateCheck,
  archiveDownload,veoNewAllowed:false,partnerConfigured:kind=>kind==="omni"?omni.configured():kind==="runway"?runway.configured():false,framePath,saveFrame,strictVideoPrompt:typeof provider.validate==="function",videoMedia,veoConfigured:kind=>kind==="veo-fast"?veoFast.configured():veo.configured(),generatePhoto:content.generatePhoto,describeDishes:editor.describeDishes,previewEnabled,chatMode,photoPath:content.photoPath,savePhoto:content.savePhoto,
  publish(item){
   // All reads/duplicate check and writes are synchronous in the single PM2 process.
   const approved=readApproved();
   if(guard.checkDuplicate(item)!==false)throw Error("Duplicate recipe");
   const id="ai-production-"+item.id;
   if(approved.some(r=>r.id===id))throw Error("Already published");
   const privatePhoto=content.photoPath(item.id);
   if(!fs.existsSync(privatePhoto))throw Error("Missing approved photo");
   const filename=id+".jpg",target=path.join(mediaDir,filename);
   const mediaUrl="/recipe-import-images/"+filename;
   const row=professionalRow({...item.draft,"Geçici ID":item.id,"Fotoğraf":mediaUrl,"E-Kitap Görsel URL":mediaUrl,"Editör Kararı":"Onaylandı","Editoryal Durum":"Onaylandı"});
   const recipe=buildRecipe(row,HEADERS);
   if(!recipe||!recipe.mediaUrl||!recipe.title)throw Error("Import validation failed");
   fs.copyFileSync(privatePhoto,target,fs.constants.COPYFILE_EXCL);
   const published={...recipe,id,systemKey:id,importRecipeId:nextRecipeId(approved),status:"approved",publishEnabled:true,approvedAt:new Date().toISOString(),source:"nili_creator",productionId:item.id,socialTitle:item.draft.socialTitle,socialDescription:item.draft.socialDescription,socialHashtags:item.draft.hashtags};
   // Never automatically roll back an ambiguous write: reconciliation is manual.
   writeApproved([...approved,published]);
   return {recipeId:published.importRecipeId,id};
  }
 });
 function exportBatch(date){
  const batch=studio.list().batches.find(b=>b.date===date);
  if(!batch)throw Error("Batch not found");
  const rows=batch.items.filter(i=>i.draft&&!i.recipeCancelled).map(i=>professionalRow({...i.draft,"Geçici ID":i.id,...(i.publication?{"Fotoğraf":"/recipe-import-images/ai-production-"+i.id+".jpg"}:{})}));
  const workbook=xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook,xlsx.utils.aoa_to_sheet([["Nili’s Kitchen"],["Yeni Tarif Yükleme"],HEADERS,...rows]),"Yeni Tarif Yükleme");
  return xlsx.write(workbook,{bookType:"xlsx",type:"buffer"});
 }
 const bridge=createProductionBridge({studio,repo:bridgeRepo,token:bridgeToken,conversationUrl,enabled:bridgeEnabled,chatMode});
 const excel=createProductionExcelSync({masterFile,privateDir,studio,readApproved});
 return {studio,exportBatch,chatMode,bridge,syncExcel:excel.sync,excelStatus:excel.status};
}

