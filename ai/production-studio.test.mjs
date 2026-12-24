import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createProductionStudio,previewErrorCode} from "./production-studio.mjs";
function fixture(t,overrides={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-production-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const jobs=[];let submissions=0,published=0;
 const studio=createProductionStudio({file:path.join(dir,"state.json"),clock:()=>new Date("2026-12-24T03:00:00Z"),
 selectDishes:async()=>Array.from({length:9},(_,i)=>({dish:"Dish "+i,country:"Country "+i})),
 checkDuplicate:async()=>false,recipeClient:{generate:async()=>({title:"Test"})},makePrompt:async()=>"Test prompt",
 queue:{list:()=>jobs,enqueue:()=>{const j={id:String(jobs.length),state:"queued"};jobs.push(j);return j;},submit:async id=>{submissions++;const j=jobs.find(x=>x.id===id);j.state="submitted";return j;},refresh:async id=>{const j=jobs.find(x=>x.id===id);j.state="succeeded";j.videoUrl="https://example.com/video";return j;}},
 publish:async()=>{published++;},...overrides});
 return {studio,counts:()=>({submissions,published})};
}
test("two approvals and seven video cap",async t=>{
 const {studio,counts}=fixture(t);const b=await studio.propose();assert.equal(b.items.length,9);assert.deepEqual(await studio.propose(),b);
 await studio.tick();assert.equal(counts().submissions,0);
 for(const i of b.items.slice(0,7))await studio.approveDish(i.id);
 await assert.rejects(studio.approveDish(b.items[7].id));
 await assert.rejects(studio.approveVideo(b.items[0].id));
 await studio.tick();await studio.tick();assert.equal(counts().submissions,7);assert.equal(counts().published,0);
 await studio.approveVideo(b.items[0].id);assert.equal(counts().published,1);
 await assert.rejects(studio.approveVideo(b.items[0].id));
});
test("catalog uncertainty blocks proposals",async t=>{const {studio}=fixture(t,{checkDuplicate:async()=>undefined});await assert.rejects(studio.propose());});
test("duplicate at publication blocks write",async t=>{let duplicate=false;const {studio,counts}=fixture(t,{checkDuplicate:async()=>duplicate});const b=await studio.propose();await studio.approveDish(b.items[0].id);await studio.tick();await studio.tick();duplicate=true;await assert.rejects(studio.approveVideo(b.items[0].id));assert.equal(counts().published,0);});

test("a missing photo prevents publication, upload unlocks review",async t=>{
 const {studio,counts}=fixture(t,{photoPath:()=>"/test.jpg",generatePhoto:async()=>{throw Error("failed");},savePhoto:async()=>true});
 const b=await studio.propose();const id=b.items[0].id;await studio.approveDish(id);await studio.tick();await studio.tick();
 await assert.rejects(studio.approveVideo(id),/photo required/);assert.equal(counts().published,0);
 await studio.attachPhoto(id,Buffer.from("test"));await studio.approveVideo(id);assert.equal(counts().published,1);
});
test("notification only once per proposal and review",async t=>{
 const {studio}=fixture(t);const messages=[];const notify=async m=>{messages.push(m.type);return true;};
 const b=await studio.propose();await studio.notifyPending(notify);await studio.notifyPending(notify);
 await studio.approveDish(b.items[0].id);await studio.tick();await studio.tick();await studio.notifyPending(notify);await studio.notifyPending(notify);
 assert.deepEqual(messages,["proposal","review"]);
});
test("previous proposals are supplied to the next day's editor and repeat is blocked",async t=>{
 let now=new Date("2026-12-24T03:00:00Z");let history;
 const candidates=Array.from({length:9},(_,i)=>({dish:"Dish "+i,country:"Country "+i}));
 const {studio}=fixture(t,{clock:()=>now,selectDishes:async h=>{history=h;return candidates;}});
 await studio.propose();assert.deepEqual(history,[]);
 now=new Date("2026-12-25T03:00:00Z");await assert.rejects(studio.propose(),/Not enough unique/);assert.equal(history.length,9);
});

test("reserves allow nine unique dishes despite duplicate candidates",async t=>{
 const candidates=Array.from({length:12},(_,i)=>({dish:"Dish "+i,country:"Country "+i}));
 const {studio}=fixture(t,{selectDishes:async()=>[{dish:"Dish 1",country:"Country 1"},...candidates],checkDuplicate:async c=>["Dish 0","Dish 2","Dish 3"].includes(c.dish)});
 const b=await studio.propose();assert.equal(b.items.length,9);
 assert.equal(b.items.some(i=>["Dish 0","Dish 2","Dish 3"].includes(i.dish)),false);
 assert.equal(new Set(b.items.map(i=>i.country)).size,9);
});
test("insufficient new dishes creates no partial batch",async t=>{
 const {studio}=fixture(t,{checkDuplicate:async c=>c.dish==="Dish 0"});
 await assert.rejects(studio.propose(),/Not enough unique/);
 assert.deepEqual(studio.list().batches,[]);
});

test("proposal uses one fresh catalog snapshot, approvals recheck live data",async t=>{
 let snapshots=0,checks=0;
 const {studio}=fixture(t,{snapshotDuplicateCheck:()=>{snapshots++;return ()=>false;},checkDuplicate:async()=>{checks++;return false;}});
 const b=await studio.propose();assert.equal(snapshots,1);assert.equal(checks,0);
 await studio.approveDish(b.items[0].id);assert.equal(checks,1);
});

test("existing proposal gets info and a photo before first approval; no video and no repeated photo calls",async t=>{
 let descriptions=0,photos=0;
 const {studio,counts}=fixture(t,{previewEnabled:true,
 describeDishes:async items=>{descriptions++;return items.map(i=>({id:i.id,description:"A traditional dish",ingredients:"Main ingredients",regionalNote:"Regional style"}));},
 generatePhoto:async()=>{photos++;return true;}
 });
 const b=await studio.propose();assert.equal(b.items.length,9);await assert.rejects(studio.approveDish(b.items[0].id),/Preview required/);
 for(let i=0;i<9;i++)await studio.tick();
 assert.equal(descriptions,1);assert.equal(photos,9);assert.equal(counts().submissions,0);
 assert.ok(studio.list().batches[0].items.every(i=>i.photoReady&&i.preview&&i.previewState==="ready"));
 await studio.approveDish(b.items[0].id);await studio.tick();
 assert.equal(photos,9);assert.equal(counts().submissions,1);
});
test("preview retry requires explicit request; next tick does not repeat failed photo",async t=>{
 let attempts=0;
 const {studio}=fixture(t,{previewEnabled:true,describeDishes:async items=>items.map(i=>({id:i.id,description:"dish",ingredients:"ingredients",regionalNote:"region"})),generatePhoto:async()=>{attempts++;throw Error("provider failure")}});
 const b=await studio.propose();
 for(let i=0;i<11;i++)await studio.tick();
 assert.equal(attempts,1);assert.ok(studio.list().batches[0].items.every(i=>i.previewState==="attention"));assert.equal(studio.list().previewBlock.code,"PREVIEW_UNKNOWN_ERROR");
 await studio.queuePreviews(b.date);await studio.tick();assert.equal(attempts,2);
});

test("preview provider failures are classified without recording sensitive content",()=>{
 assert.equal(previewErrorCode(Object.assign(Error("Your organization must be verified. secret-token"),{status:403})),"OPENAI_ORGANIZATION_VERIFICATION_REQUIRED");
 assert.equal(previewErrorCode(Object.assign(Error("secret payload"),{status:429})),"OPENAI_HTTP_429");
 assert.equal(previewErrorCode(Object.assign(Error("private path"),{code:"EACCES"})),"PHOTO_FILE_EACCES");
});
test("legacy failed preview queue pauses after restart until explicit retry",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-preview-migrate-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,"state.json"),date="2026-12-24";
 fs.writeFileSync(file,JSON.stringify({batches:[{date,items:[{id:"old",dish:"A",country:"B",state:"proposed",previewState:"attention"},{id:"new",dish:"C",country:"D",state:"proposed",previewState:"queued"}]}]}));
 let attempts=0;const {studio}=fixture(t,{file,previewEnabled:true,generatePhoto:async()=>{attempts++}});
 await studio.tick();assert.equal(attempts,0);assert.equal(studio.list().previewBlock.code,"PREVIOUS_PREVIEW_FAILURE");
 assert.ok(studio.list().batches[0].items.every(i=>i.previewState==="attention"));
});

import {CHAT_FIELDS} from "./production-chat-package.mjs";
function chatPackage(){
 return {version:1,items:["TR","IT","FR","JP","MX","GB","PE","KR","AU"].map((countryCode,i)=>({
  dish:"Chat Dish "+i,country:"Country "+i,countryCode,photoFile:"dish-"+i+".jpg",
  preview:{description:"Description",ingredients:"Ingredients",regionalNote:"Regional note"},
  draft:{...Object.fromEntries(CHAT_FIELDS.map(k=>[k,"Content"])), "Türkçe Ad":"Türkçe "+i,"Zorluk":"Orta",socialTitle:"Title",socialDescription:"Description",hashtags:["#a","#b","#c","#d","#e"]},
  videoPrompt:"x".repeat(4600)
 }))};
}
test("chat mode imports nine complete records without OpenAI; only approved Seedance calls",async t=>{
 const forbidden=()=>{throw Error("Unexpected paid OpenAI call");};
 const {studio,counts}=fixture(t,{chatMode:true,previewEnabled:true,selectDishes:forbidden,describeDishes:forbidden,generatePhoto:forbidden,recipeClient:{generate:forbidden},makePrompt:forbidden,savePhoto:async()=>true});
 await assert.rejects(studio.propose(),/ChatGPT package required/);
 const pack=chatPackage(),result=await studio.importChatPackage(pack);
 assert.equal(result.items.length,9);
 await assert.rejects(studio.queuePreviews(result.date),/ChatGPT package required/);
 await studio.tick();assert.equal(counts().submissions,0);
 await assert.rejects(studio.approveDish(result.items[0].id),/Preview required/);
 await studio.attachPhoto(result.items[0].id,Buffer.from("photo"));
 const retry=await studio.importChatPackage(pack);
 assert.equal(retry.items[0].id,result.items[0].id);assert.equal(retry.items[0].photoReady,true);
 for(const i of retry.items.slice(1))await studio.attachPhoto(i.id,Buffer.from("photo"));
 for(const i of retry.items.slice(0,7))await studio.approveDish(i.id);
 await assert.rejects(studio.approveDish(retry.items[7].id),/Seven video limit/);
 await assert.rejects(studio.importChatPackage(pack),/Batch already approved/);
 await studio.tick();await studio.tick();assert.equal(counts().submissions,7);assert.equal(counts().published,0);
 await studio.approveVideo(retry.items[0].id);assert.equal(counts().published,1);
});
test("invalid, duplicate and conflicting chat packages never write partial batches",async t=>{
 let duplicate=false;
 const {studio}=fixture(t,{chatMode:true,checkDuplicate:async()=>duplicate});
 const bad=chatPackage();bad.items[8].videoPrompt="short";
 await assert.rejects(studio.importChatPackage(bad),/Invalid ChatGPT package prompt/);
 duplicate=true;await assert.rejects(studio.importChatPackage(chatPackage()),/Duplicate or unverified catalog/);
 assert.equal(studio.list().batches.length,0);
 duplicate=false;const good=chatPackage();const a=await studio.importChatPackage(good);
 good.items[0].dish="New dish";
 await assert.rejects(studio.importChatPackage(good),/Different daily batch/);
 assert.equal(studio.list().batches[0].items[0].id,a.items[0].id);
 good.replaceUnapproved=true;const b=await studio.importChatPackage(good);
 assert.notEqual(b.items[0].id,a.items[0].id);
});


test("bridge imports all photos atomically and same commit never duplicates a batch",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-bridge-atomic-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let attempts=0;const forbidden=()=>{throw Error("Unexpected OpenAI call");};
 const {studio,counts}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>{attempts++;fs.writeFileSync(path.join(dir,id+".jpg"),buffer,{flag:"wx"});},selectDishes:forbidden,generatePhoto:forbidden,recipeClient:{generate:forbidden},makePrompt:forbidden});
 const payload={...chatPackage(),date:"2026-12-24"},photos=new Map(payload.items.map(i=>[i.photoFile,Buffer.from("photo")]));
 const commit="a".repeat(40);
 const result=await studio.importBridgePackage({payload,photos,commit});assert.equal(result.items.length,9);
 assert.equal(attempts,9);assert.equal(studio.list().batches[0].bridgeCommit,commit);
 assert.ok(studio.list().batches[0].items.every(i=>i.photoReady&&i.draft&&i.videoPrompt));
 await studio.tick();assert.equal(counts().submissions,0);assert.equal(counts().published,0);
 assert.equal((await studio.importBridgePackage({payload,photos,commit})).alreadyImported,true);assert.equal(attempts,9);
 await studio.approveDish(result.items[0].id);await studio.tick();await studio.tick();assert.equal(counts().submissions,1);assert.equal(counts().published,0);
 await assert.rejects(studio.importBridgePackage({payload,photos,commit:"b".repeat(40)}),/Batch already approved/);
 await studio.approveVideo(result.items[0].id);assert.equal(counts().published,1);
});
test("bridge failed photo leaves previous state untouched and removes only its own staged files",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-bridge-rollback-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let attempts=0;const {studio}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>{fs.writeFileSync(path.join(dir,id+".jpg"),buffer,{flag:"wx"});if(++attempts===4)throw Error("PHOTO_FAILURE");}});
 await studio.importChatPackage(chatPackage());
 const before=studio.list(),payload={...chatPackage(),date:"2026-12-24"},photos=new Map(payload.items.map(i=>[i.photoFile,Buffer.from("photo")]));
 fs.writeFileSync(path.join(dir,"existing.jpg"),"keep");
 await assert.rejects(studio.importBridgePackage({payload,photos,commit:"a".repeat(40)}),/PHOTO_FAILURE/);
 assert.deepEqual(studio.list(),before);assert.deepEqual(fs.readdirSync(dir),["existing.jpg"]);
});

function validMaster(){
 const head="Create exactly 8-second cooking film.\nCHEF — MANDATORY:\n30–35 year old female chef. Image 1 is original logo: left chest, name right chest, flag right upper sleeve. Head completely uncovered, hair tied back, short natural nails, no nail polish, natural makeup, no headscarf.\nFORMAT:\n9:16\nSETTING:\nKitchen\nINGREDIENTS:\nFood\nTIMELINE:\n0.0–6.0s: cooking. 6.0–8.0s: still plate.\nCONTINUITY:\nConsistent ingredients.\nPHYSICAL REALISM:\nVisible hands.\nAUTHENTICITY:\nRegional.\nBRANDING:\nOnly on jacket.\nNEGATIVE PROMPT:\nNo duplication.\nAUDIO:\nNatural kitchen ambience, no music.\nFINAL FRAME:\nImage 2 is final dish reference. ";
 return (head+"Visible practical regional culinary preparation. ".repeat(100)).slice(0,4700).trim();
}
test("manual Gemini selection caps two and never submits paid Seedance",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-gemini-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let uploads=0;
 const {studio,counts}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer),videoMedia:{store:async()=>{uploads++;},videoPath:id=>id+".mp4",coverPath:id=>id+".jpg"}});
 const p={...chatPackage(),date:"2026-12-24"};p.items.forEach(i=>i.videoPrompt=validMaster());
 const b=await studio.importBridgePackage({payload:p,photos:new Map(p.items.map(i=>[i.photoFile,Buffer.from("photo")])),commit:"a".repeat(40)});
 const [first,second,third,fourth,fifth]=b.items.map(i=>i.id);
 await studio.approveGemini(first);await studio.approveGemini(second);
 await assert.rejects(studio.approveGemini(third),/Gemini video limit/);
 await studio.tick();assert.equal(counts().submissions,0);
 await studio.cancelPart(first,"recipe");await studio.attachVideo(first,Buffer.from("video"));await studio.approveVideo(first);
 assert.equal(uploads,1);assert.equal(counts().published,0);assert.equal(studio.localVideoFile(first),first+".mp4");
 await studio.cancelPart(third,"video");await studio.approveVideo(third);assert.equal(counts().published,1);
 await studio.cancelPart(fourth,"all");assert.equal(studio.list().batches[0].items.find(i=>i.id===fourth).state,"rejected");
 await assert.rejects(studio.approveDish(fourth));
 await studio.approveDish(fifth);await studio.tick();await studio.tick();assert.equal(counts().submissions,1);
});
test("prompt correction package modifies prompts only, rejects mismatch and starts no generation",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-correct-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {studio,counts}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer)});
 const payload={...chatPackage(),date:"2026-12-24"};
 await studio.importBridgePackage({payload,photos:new Map(payload.items.map(i=>[i.photoFile,Buffer.from("photo")])),commit:"a".repeat(40)});
 const before=studio.list(),corrections={version:1,date:payload.date,items:payload.items.map(i=>({dish:i.dish,countryCode:i.countryCode,videoPrompt:validMaster()}))};
 const bad=structuredClone(corrections);bad.items[8].dish="wrong";
 await assert.rejects(studio.setVideoPrompts(bad));assert.deepEqual(studio.list(),before);
 assert.deepEqual(await studio.setVideoPrompts(corrections),{updated:9,skipped:[]});
 const after=studio.list();assert.deepEqual(after.batches[0].items.map(i=>({...i,videoPrompt:""})),before.batches[0].items.map(i=>({...i,videoPrompt:""})));
 assert.equal(counts().submissions,0);assert.equal(counts().published,0);
});
test("final approval archives existing Seedance result before publicity; failure leaves review and no new paid job",async t=>{
 let fail=true,archives=0;
 const {studio,counts}=fixture(t,{archiveDownload:async url=>{assert.equal(url,"https://example.com/video");if(fail)throw Error("download failed");return Buffer.from("video")},videoMedia:{store:async()=>{archives++;}}});
 const b=await studio.propose(),id=b.items[0].id;
 await studio.approveDish(id);await studio.tick();await studio.tick();
 await assert.rejects(studio.approveVideo(id),/Video archive required/);
 assert.equal(studio.list().batches[0].items[0].state,"review");assert.equal(counts().published,0);assert.equal(counts().submissions,1);
 fail=false;await studio.approveVideo(id);
 assert.equal(archives,1);assert.equal(counts().published,1);assert.equal(counts().submissions,1);assert.equal(studio.list().batches[0].items[0].localVideo,true);
});
test("seven Seedance and two Gemini meal assignments allow unlimited explicit retries on the same day",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-unlimited-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let retired=0;
 const {studio,counts}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer),videoMedia:{store:async()=>{},retire:()=>({id:"archive-"+(++retired),rollback(){}})}});
 const p={...chatPackage(),date:"2026-12-24"};p.items.forEach(i=>i.videoPrompt=validMaster());
 const b=await studio.importBridgePackage({payload:p,photos:new Map(p.items.map(i=>[i.photoFile,Buffer.from("photo")])),commit:"b".repeat(40)});
 const ids=b.items.map(i=>i.id);
 for(const id of ids.slice(0,7))await studio.approveDish(id);
 await assert.rejects(studio.approveDish(ids[7]),/Seven video limit/);
 for(const id of ids.slice(7))await studio.approveGemini(id);
 await studio.tick();
 const progressing=studio.progress().items.find(x=>x.id===ids[0]);assert.equal(progressing.jobState,"submitted");assert.equal(progressing.retryAllowed,false);assert.equal(progressing.attempts,1);
 await assert.rejects(studio.retryVideo(ids[0]));await studio.tick();assert.equal(counts().submissions,7);
 for(let n=0;n<3;n++){await studio.retryVideo(ids[0]);await assert.rejects(studio.retryVideo(ids[0]));await studio.tick();await studio.tick();}
 assert.equal(counts().submissions,10);assert.equal(studio.progress().items.find(x=>x.id===ids[0]).attempts,4);
 await studio.attachVideo(ids[7],Buffer.from("first"));await studio.retryGemini(ids[7]);await studio.attachVideo(ids[7],Buffer.from("second"));await studio.retryGemini(ids[7]);
 assert.equal(retired,2);assert.equal(counts().submissions,10);assert.equal(studio.list().batches[0].items[7].state,"gemini");
 assert.equal(studio.list().batches[0].items[7].previousAttempts.length,2);
});
