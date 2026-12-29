import {createHash} from "node:crypto";
import {validateChatPackage} from "./production-chat-package.mjs";
const SHA=/^[a-f0-9]{40}$/;
const REPO=/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
const MAX_PHOTO=20*1024*1024,MAX_TOTAL=60*1024*1024,MAX_JSON=950000;
const dateInAlmaty=clock=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(clock()).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
function chatUrl(value){
 try{const u=new URL(value);if(u.protocol==="https:"&&u.hostname==="chatgpt.com"&&!u.username&&!u.password&&!u.port&&/^\/(?:g\/[^/]+\/)?c\/[A-Za-z0-9-]+\/?$/.test(u.pathname)){u.search="";u.hash="";return u.href;}}catch{}
 return "";
}
const fail=code=>{throw Object.assign(Error("Bridge operation blocked"),{bridgeCode:code});};
export function createProductionBridge({studio,repo,token,conversationUrl,enabled=false,chatMode=false,fetchImpl=globalThis.fetch,clock=()=>new Date()}){
 const configured=Boolean(enabled&&chatMode&&REPO.test(repo||"")&&typeof token==="string"&&token.trim()&&typeof fetchImpl==="function");
 const url=chatUrl(conversationUrl),root="https://api.github.com/repos/"+(configured?repo:"");
 let state={state:enabled?(configured?"waiting":"configuration_required"):"disabled"},lastAttempt=null,busy=false;
 const api=async(suffix,limit=2*1024*1024)=>{
  let response;
  try{response=await fetchImpl(root+suffix,{headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"Nili-Kitchen-Production-Bridge"},redirect:"error",signal:AbortSignal.timeout(30000)});}catch{fail("BRIDGE_CONNECTION");}
  if(!response.ok)fail("BRIDGE_HTTP_"+response.status);
  const chunks=[];let length=0;
  try{
   for await(const chunk of response.body){length+=chunk.length;if(length>limit)fail("BRIDGE_RESPONSE_TOO_LARGE");chunks.push(Buffer.from(chunk));}
   return JSON.parse(Buffer.concat(chunks,length).toString("utf8"));
  }catch(error){if(error?.bridgeCode)throw error;fail("BRIDGE_JSON_INVALID");}
 };
 async function blob(entry,max){
  if(!entry||entry.type!=="blob"||entry.mode!=="100644"||!SHA.test(entry.sha)||!Number.isSafeInteger(entry.size)||entry.size<1||entry.size>max)fail("BRIDGE_INVALID_FILE");
  const result=await api("/git/blobs/"+entry.sha,Math.ceil(max*1.5)+8192);
  if(result.encoding!=="base64"||result.sha!==entry.sha||typeof result.content!=="string")fail("BRIDGE_INVALID_BLOB");
  const data=Buffer.from(result.content,"base64");
  if(data.length!==entry.size||data.length>max||createHash("sha1").update("blob "+data.length+"\0").update(data).digest("hex")!==entry.sha)fail("BRIDGE_CHECKSUM");
  return data;
 }
 function publicStatus(){return {...state,enabled,configured,conversationUrl:url,repo:configured?repo:""};}
 async function tick(){
  if(!configured||busy)return;
  const previous=state;busy=true;state={state:"checking"};let commit=null;
  try{
   const info=await api("");
   if(info.private!==true||info.visibility!=="private"||String(info.full_name).toLowerCase()!==repo.toLowerCase())fail("BRIDGE_NOT_PRIVATE");
   const ref=await api("/git/ref/heads/main");
   commit=ref.object?.sha;
   if(ref.object?.type!=="commit"||!SHA.test(commit))fail("BRIDGE_INVALID_COMMIT");
   if(studio.list().batches.some(b=>b.bridgeCommit===commit||b.bridgeCommits?.includes(commit))){state={state:"ready",commit};lastAttempt=commit;return;}
   if(lastAttempt===commit){state=previous;return;}
   const object=await api("/git/commits/"+commit);
   const treeSha=object.tree?.sha;
   if(!SHA.test(treeSha))fail("BRIDGE_INVALID_TREE");
   const tree=await api("/git/trees/"+treeSha+"?recursive=1");
   if(tree.truncated||!Array.isArray(tree.tree))fail("BRIDGE_INVALID_TREE");
   const entries=new Map(tree.tree.map(e=>[e.path,e]));
   const entry=entries.get("nili-package.json");
   if(!entry){state={state:"waiting"};lastAttempt=commit;return;}
   let payload;
   try{payload=JSON.parse((await blob(entry,MAX_JSON)).toString("utf8"));}catch(error){if(error?.bridgeCode)throw error;fail("BRIDGE_MANIFEST_INVALID");}
   if(payload.approval!=="chat-approved"||payload.date!==dateInAlmaty(clock)){state={state:"waiting",code:"BRIDGE_NOT_APPROVED_OR_TODAY"};lastAttempt=commit;return;}
   let items;
   try{items=validateChatPackage(payload);}catch{fail("BRIDGE_PACKAGE_INVALID");}
   state={state:"receiving",received:0,total:items.length};
   let total=0;
   const photos=new Map();
   for(const item of items){
    for(const name of [item.photoFile,...(item.runwayFrameFile?[item.runwayFrameFile]:[])]){
    const photo=entries.get("photos/"+name);
    if(!Number.isSafeInteger(photo?.size)||photo.size<1||photo.size>MAX_PHOTO||total+photo.size>MAX_TOTAL)fail("BRIDGE_PHOTO_LIMIT");
    const bytes=await blob(photo,MAX_PHOTO);total+=bytes.length;
    photos.set(name,bytes);}
    state={state:"receiving",received:items.filter(i=>photos.has(i.photoFile)&&(!i.runwayFrameFile||photos.has(i.runwayFrameFile))).length,total:items.length};
   }
   try{await studio.importBridgePackage({payload,photos,commit});}
   catch(error){
    const allowed=new Map([["Studio busy","BRIDGE_BUSY"],["Batch already approved","BRIDGE_BATCH_APPROVED"],["Different daily batch","BRIDGE_REPLACE_CONFIRMATION"],["Duplicate or unverified catalog","BRIDGE_DUPLICATE_OR_CATALOG"],["Duplicate ChatGPT package title","BRIDGE_DUPLICATE_TITLE"],["Previously rejected dish","BRIDGE_REJECTED_DISH"]]);
    fail(allowed.get(error?.message)||"BRIDGE_IMPORT_BLOCKED");
   }
   lastAttempt=commit;state={state:"ready",commit};
  }catch(error){
   const code=error?.bridgeCode||"BRIDGE_FAILED";
   // Network or studio-busy errors can recover; validation/approval failures require Admin retry or a fresh commit.
   const transient=code==="BRIDGE_CONNECTION"||code==="BRIDGE_BUSY"||/^BRIDGE_HTTP_(408|429|5\d\d)$/.test(code);
   if(commit&&SHA.test(commit)&&!transient)lastAttempt=commit;
   state={state:"attention",code};
  }finally{busy=false;}
 }
 function retry(){if(!busy){lastAttempt=null;if(configured)void tick();else state={state:enabled?"configuration_required":"disabled"};}return publicStatus();}
 return {tick,status:publicStatus,retry};
}
