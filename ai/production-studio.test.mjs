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
test("two approvals and no application-level Seedance cap",async t=>{
 const {studio,counts}=fixture(t);const b=await studio.propose();assert.equal(b.items.length,9);assert.deepEqual(await studio.propose(),b);
 await studio.tick();assert.equal(counts().submissions,0);
 for(const i of b.items)await studio.approveDish(i.id);
 await assert.rejects(studio.approveVideo(b.items[0].id));
 await studio.tick();await studio.tick();assert.equal(counts().submissions,9);assert.equal(counts().published,0);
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
 for(const i of retry.items)await studio.approveDish(i.id);
 await assert.rejects(studio.importChatPackage(pack),/Batch already approved/);
 await studio.tick();await studio.tick();assert.equal(counts().submissions,9);assert.equal(counts().published,0);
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
test("manual Gemini selection has no two-meal cap and never submits paid Seedance",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-gemini-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let uploads=0;
 const {studio,counts}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer),videoMedia:{store:async()=>{uploads++;},videoPath:id=>id+".mp4",coverPath:id=>id+".jpg"}});
 const p={...chatPackage(),date:"2026-12-24"};p.items.forEach(i=>i.videoPrompt=validMaster());
 const b=await studio.importBridgePackage({payload:p,photos:new Map(p.items.map(i=>[i.photoFile,Buffer.from("photo")])),commit:"a".repeat(40)});
 const [first,second,third,fourth,fifth]=b.items.map(i=>i.id);
 await studio.approveGemini(first);await studio.approveGemini(second);
 await studio.approveGemini(third);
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
test("provider choice and explicit retries remain independent on the same day",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-unlimited-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let retired=0;
 const {studio,counts}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer),videoMedia:{store:async()=>{},retire:()=>({id:"archive-"+(++retired),rollback(){}})}});
 const p={...chatPackage(),date:"2026-12-24"};p.items.forEach(i=>i.videoPrompt=validMaster());
 const b=await studio.importBridgePackage({payload:p,photos:new Map(p.items.map(i=>[i.photoFile,Buffer.from("photo")])),commit:"b".repeat(40)});
 const ids=b.items.map(i=>i.id);
 for(const id of ids.slice(0,7))await studio.approveDish(id);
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


test("variable chat packages allow one to thirty meals and repeat selected countries without losing duplicate protection",async t=>{
 const {studio}=fixture(t,{chatMode:true,savePhoto:async()=>true});
 const full=chatPackage(),pack={version:1,items:full.items.slice(0,3).map(i=>({...i,country:"Italy",countryCode:"IT"}))};
 const initial=await studio.importChatPackage(pack);assert.equal(initial.items.length,3);
 await assert.rejects(studio.importChatPackage({...pack,items:pack.items.slice(0,1)}),/Different daily batch/);
 assert.equal(studio.list().batches[0].items.length,3);
 const reduced=await studio.importChatPackage({...pack,items:pack.items.slice(0,1),replaceUnapproved:true});
 assert.equal(reduced.items[0].id,initial.items[0].id);assert.equal(studio.list().batches[0].items.length,1);
 await assert.rejects(studio.importChatPackage({version:1,items:[]}),/Invalid ChatGPT package/);
 await assert.rejects(studio.importChatPackage({version:1,items:Array.from({length:31},()=>full.items[0])}),/Invalid ChatGPT package/);
 await assert.rejects(studio.importChatPackage({version:1,items:[pack.items[0],{...pack.items[0],photoFile:"other.jpg"}]}),/Duplicate ChatGPT package title/);
});
test("variable bridge rejects extra and missing photos; one selected meal imports atomically",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-variable-bridge-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {studio}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer,{flag:"wx"})});
 const payload={...chatPackage(),date:"2026-12-24"};payload.items=payload.items.slice(0,1);
 const photos=new Map(payload.items.map(i=>[i.photoFile,Buffer.from("photo")]));
 await assert.rejects(studio.importBridgePackage({payload,photos:new Map(),commit:"a".repeat(40)}),/Invalid bridge photo set/);
 await assert.rejects(studio.importBridgePackage({payload,photos:new Map([...photos,["extra.jpg",Buffer.from("x")]]),commit:"a".repeat(40)}),/Invalid bridge photo set/);
 const result=await studio.importBridgePackage({payload,photos,commit:"a".repeat(40)});assert.equal(result.items.length,1);
 assert.equal((await studio.importBridgePackage({payload,photos,commit:"a".repeat(40)})).alreadyImported,true);
});

test("explicit append preserves previously approved meals and permits resuming photos or new packages",async t=>{
 const {studio}=fixture(t,{chatMode:true,savePhoto:async()=>true});
 const pack=chatPackage(),first=await studio.importChatPackage({version:1,items:[pack.items[0]]});
 await studio.attachPhoto(first.items[0].id,Buffer.from("photo"));await studio.approveDish(first.items[0].id);
 const next={version:1,appendToDay:true,items:pack.items.slice(1,4)};
 const append=await studio.importChatPackage(next);await studio.attachPhoto(append.items[0].id,Buffer.from("photo"));
 const retry=await studio.importChatPackage(next);assert.equal(retry.items[0].id,append.items[0].id);assert.equal(retry.items[0].photoReady,true);
 assert.equal(studio.list().batches[0].items.length,4);assert.equal(studio.list().batches[0].items[0].state,"approved");
 await assert.rejects(studio.importChatPackage({...next,items:[pack.items[0]]}),/Duplicate ChatGPT package title/);
});
test("explicit bridge append preserves prior commit identities and existing approved meals",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-append-bridge-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {studio}=fixture(t,{chatMode:true,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer,{flag:"wx"})});
 const all=chatPackage().items;const first={version:1,date:"2026-12-24",items:all.slice(0,1)},second={...first,appendToDay:true,items:all.slice(1,4)};
 const photos=p=>new Map(p.items.map(i=>[i.photoFile,Buffer.from("photo")]));
 const a=await studio.importBridgePackage({payload:first,photos:photos(first),commit:"a".repeat(40)});await studio.approveDish(a.items[0].id);
 const b=await studio.importBridgePackage({payload:second,photos:photos(second),commit:"b".repeat(40)});assert.equal(b.items.length,3);
 assert.equal(studio.list().batches[0].items.length,4);assert.equal(studio.list().batches[0].items[0].state,"approved");
 assert.equal((await studio.importBridgePackage({payload:first,photos:photos(first),commit:"a".repeat(40)})).alreadyImported,true);
});

test("twelve selected dishes can all use Seedance without fixed package or provider quota",async t=>{
 const {studio,counts}=fixture(t,{chatMode:true,savePhoto:async()=>true});
 const template=chatPackage().items[0];
 const items=Array.from({length:12},(_,i)=>({...template,dish:"New dish "+i,photoFile:"new-"+i+".jpg",draft:{...template.draft,"Türkçe Ad":"Yeni yemek "+i}}));
 const batch=await studio.importChatPackage({version:1,items});assert.equal(batch.items.length,12);
 for(const i of batch.items){await studio.attachPhoto(i.id,Buffer.from("photo"));await studio.approveDish(i.id);}
 await studio.tick();await studio.tick();assert.equal(counts().submissions,12);assert.equal(counts().published,0);
});

test("published and rejected meals disappear from Admin after 24 hours without deleting publication or pending meals",async t=>{
 let now=new Date("2026-12-24T03:00:00Z");const {studio,counts}=fixture(t,{clock:()=>now});
 const b=await studio.propose(),[approved,rejected,pending]=b.items;
 await studio.approveDish(approved.id);await studio.tick();await studio.tick();await studio.approveVideo(approved.id);await studio.reject(rejected.id);
 const read=()=>studio.adminList().batches.flatMap(x=>x.items);
 assert.equal(read().find(i=>i.id===approved.id).archiveAt,"2026-12-25T03:00:00.000Z");
 now=new Date("2026-12-25T02:59:59Z");assert(read().some(i=>i.id===approved.id));
 now=new Date("2026-12-25T03:00:00Z");assert(!read().some(i=>i.id===approved.id||i.id===rejected.id));assert(read().some(i=>i.id===pending.id));assert(!studio.progress(true).items.some(i=>i.id===approved.id));assert(studio.list().batches[0].items.some(i=>i.id===approved.id&&i.state==="published"));assert.equal(counts().published,1);
});
test("legacy published missing MP4 can be archived from original URL without generation or republishing; failed download allows original upload",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-legacy-published-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,"state.json"),id="legacy",id2="legacy2";fs.writeFileSync(file,JSON.stringify({batches:[{date:"2026-12-24",items:[id,id2].map(id=>({id,state:"published",approvedAt:"2026-12-24T02:00:00Z",videoProvider:"seedance",videoUrl:"https://example.com/"+id,publication:{recipeId:id}}))}]}));
 const saved=new Set();let download=0,uploads=0;
 const {studio,counts}=fixture(t,{file,archiveDownload:async url=>{download++;if(url.endsWith(id2))throw Error("Expired");return Buffer.from("old");},videoMedia:{status:id=>({video:saved.has(id),cover:saved.has(id)}),store:async(id,bytes)=>{assert(Buffer.isBuffer(bytes));saved.add(id);uploads++;},videoPath:id=>id+".mp4",coverPath:id=>id+".jpg"}});
 assert.equal(studio.adminList().batches[0].items[0].mediaAvailable,false);
 assert.equal((await studio.archiveVideo(id)).localVideo,true);assert.equal(studio.localVideoFile(id,true),id+".jpg");await studio.archiveVideo(id);assert.equal(download,1);
 await assert.rejects(studio.archiveVideo(id2),/Video archive required/);await studio.attachVideo(id2,Buffer.from("original"));
 assert.equal(studio.list().batches[0].items[1].state,"published");assert.deepEqual(studio.list().batches[0].items[1].publication,{recipeId:id2});assert.equal(uploads,2);assert.deepEqual(counts(),{submissions:0,published:0});
});

import {createVeo} from "./veo-client.mjs";
import {createVideoQueue} from "./video-queue.mjs";
test("Veo uses two ordered assets, one 8s vertical video, and inline MP4; disabled gate makes no request",async()=>{
 const photo=Buffer.from([255,216,255,1]),png=Buffer.from("lossless PNG mock"),mp4=Buffer.from("0000ftypmock");
 const operation="projects/nili-test/locations/us-central1/publishers/google/models/veo-3.1-generate-001/operations/job-1";
 const calls=[];
 const settings={project:"nili-test",sharp:()=>({png:()=>({toBuffer:async()=>png})}),getToken:async()=>"fake-token",fetchImpl:async(url,opts)=>{
  calls.push({url,body:JSON.parse(opts.body),auth:opts.headers.Authorization});
  const response=url.endsWith(":predictLongRunning")?{name:operation}:{name:operation,done:true,response:{videos:[{mimeType:"video/mp4",bytesBase64Encoded:mp4.toString("base64")}]}};
  return new Response(JSON.stringify(response));
 }};
 const input={prompt:validMaster(),referencePhoto:photo};
 await assert.rejects(createVeo({...settings,enabled:true}).submit(input),/not configured/);assert.equal(calls.length,0);
 const veo=createVeo({...settings,enabled:true,paidApproved:true});
 await assert.rejects(veo.submit({...input,referencePhoto:undefined}),/Invalid reference photo/);
 assert.equal(calls.length,0);
 const r=await veo.submit(input);assert.equal(r.id,operation);
 assert.deepEqual(calls[0].body.parameters,{aspectRatio:"9:16",durationSeconds:8,sampleCount:1,resolution:"1080p",generateAudio:true,personGeneration:"allow_adult"});
 assert.deepEqual(calls[0].body.instances[0].referenceImages.map(x=>x.image),[{bytesBase64Encoded:png.toString("base64"),mimeType:"image/png"},{bytesBase64Encoded:photo.toString("base64"),mimeType:"image/jpeg"}]);
 assert.equal(calls[0].body.instances[0].prompt,input.prompt);assert.equal(calls[0].auth,"Bearer fake-token");
 assert.deepEqual(await veo.status(operation),{status:"succeeded",videoBytes:mp4});assert.deepEqual(calls[1].body,{operationName:operation});
 await assert.rejects(veo.status("projects/other/operations/evil"));assert.equal(calls.length,2);
});
test("Veo approval persists its own provider, auto archives only after polling, no publication until second approval",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-veo-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,"queue.json"),archived=new Set();let configured=false,submits=0,polls=0,seed=0;
 const veoProvider={configured:()=>configured,submit:async()=>{submits++;return {id:"op"};},status:async()=>++polls===1?{status:"running"}:{status:"succeeded",videoBytes:Buffer.from("mp4")}};
 const options={file,provider:{configured:()=>true,submit:async()=>{seed++;throw Error("Wrong provider");}},veoProvider,referencePhoto:()=>Buffer.from("photo"),archiveVeo:async(id,bytes)=>{assert.equal(bytes.toString(),"mp4");archived.add(id);}};
 let queue=createVideoQueue(options);
 const {studio,counts}=fixture(t,{chatMode:true,queue,veoConfigured:()=>configured,photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,buffer)=>fs.writeFileSync(path.join(dir,id+".jpg"),buffer),videoMedia:{status:id=>({video:archived.has(id),cover:archived.has(id)}),videoPath:id=>id+".mp4",coverPath:id=>id+".jpg"}});
 const p={...chatPackage(),date:"2026-12-24"};p.items.forEach(i=>i.videoPrompt=validMaster());
 const b=await studio.importBridgePackage({payload:p,photos:new Map(p.items.map(i=>[i.photoFile,Buffer.from("photo")])),commit:"a".repeat(40)});
 const id=b.items[0].id;
 await assert.rejects(studio.approveVeo(id),/Veo not configured/);await studio.tick();assert.equal(submits,0);
 configured=true;await studio.approveVeo(id);await assert.rejects(studio.approveVeo(id));await studio.tick();
 assert.equal(submits,1);assert.equal(seed,0);assert.equal(queue.list()[0].provider,"veo");
 const reopened=createVideoQueue(options);assert.equal(reopened.list()[0].providerId,"op");
 await studio.tick();assert.equal(studio.list().batches[0].items[0].state,"video");
 await studio.tick();const item=studio.list().batches[0].items[0];
 assert.equal(item.state,"review");assert.equal(item.localVideo,true);assert.equal(counts().published,0);
 await studio.approveVideo(id);assert.equal(counts().published,1);assert.equal(submits,1);
});
test("Veo ambiguous submit stays uncertain and archive failure never becomes reviewable success",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-veo-queue-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let submitCount=0,ambiguous=true;
 const file=path.join(dir,"queue.json");
 const options={file,provider:{configured:()=>true},veoProvider:{configured:()=>true,submit:async()=>{submitCount++;if(ambiguous)throw Error("timeout");return {id:"op"};},status:async()=>({status:"succeeded",videoBytes:Buffer.from("mp4")})},referencePhoto:()=>Buffer.from("photo"),archiveVeo:async()=>{throw Error("invalid geometry");}};
 const q=createVideoQueue(options),referenceId="12345678-1234-1234-1234-123456789012";
 const a=q.enqueue(validMaster(),{provider:"veo",referenceId});assert.equal((await q.submit(a.id)).state,"uncertain");
 const restarted=createVideoQueue(options);await assert.rejects(restarted.submit(a.id));assert.equal(submitCount,1);
 ambiguous=false;const b=restarted.enqueue(validMaster(),{provider:"veo",referenceId});await restarted.submit(b.id);const failed=await restarted.refresh(b.id);assert.equal(failed.state,"failed");assert.equal(failed.problem,"VEO_ARCHIVE_FAILED");
 assert.equal(failed.archived,undefined);assert.equal(submitCount,2);
});

test("Fast model dispatch is independent and uses the exact fast resource",async t=>{
 const photo=Buffer.from([255,216,255,1]),operation="projects/nili-test/locations/us-central1/publishers/google/models/veo-3.1-fast-generate-001/operations/fast-1";
 const veoFast=createVeo({variant:"fast",enabled:true,paidApproved:true,project:"nili-test",sharp:()=>({png:()=>({toBuffer:async()=>Buffer.from("png")})}),getToken:async()=>"fake",fetchImpl:async(url,opts)=>{
  assert.ok(url.includes("/veo-3.1-fast-generate-001:predictLongRunning"));
  const body=JSON.parse(opts.body);assert.equal(body.parameters.aspectRatio,"9:16");assert.equal(body.parameters.resolution,"1080p");assert.equal(body.parameters.durationSeconds,8);assert.equal(body.instances[0].referenceImages.length,2);
  return new Response(JSON.stringify({name:operation}));
 }});
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-veo-fast-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const q=createVideoQueue({file:path.join(dir,"queue.json"),provider:{configured:()=>true,submit:()=>{throw Error("wrong Seedance");}},veoProvider:{configured:()=>true,submit:()=>{throw Error("wrong standard");}},veoFastProvider:veoFast,archiveVeo:async()=>{},referencePhoto:()=>photo});
 const {studio}=fixture(t,{queue:q,chatMode:true,veoConfigured:k=>k==="veo-fast",photoPath:id=>path.join(dir,id+".jpg"),savePhoto:async(id,bytes)=>fs.writeFileSync(path.join(dir,id+".jpg"),bytes)});
 const p={...chatPackage(),date:"2026-12-24"};p.items.forEach(i=>i.videoPrompt=validMaster());
 const batch=await studio.importBridgePackage({payload:p,photos:new Map(p.items.map(i=>[i.photoFile,photo])),commit:"a".repeat(40)});
 const id=batch.items[0].id;await assert.rejects(studio.approveVeo(id),/not configured/);
 await studio.approveVeo(id,"veo-fast");await studio.tick();assert.equal(q.list()[0].provider,"veo-fast");assert.equal(q.list()[0].providerId,operation);assert.equal(q.list()[0].state,"submitted");
});

test("all-provider archive retains old completed videos without changing active list or starting production",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-all-video-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,"state.json");
 const items=Array.from({length:15},(_,n)=>({id:"video-"+n,dish:"Dish "+n,country:n===0?"Brazil":"France",state:"published",videoProvider:["veo-fast","seedance","gemini","veo"][n%4],localVideo:n!==1,videoUrl:n===1?"https://example.com/video":undefined,completedAt:"2026-12-20T00:00:00Z",publication:n===0?{recipeId:"NK-000123",id:"internal"}:undefined,draft:{secret:"not returned"}}));
 items.push({id:"cancelled",state:"published",videoCancelled:true,localVideo:true},{id:"pending",state:"proposed"});
 fs.writeFileSync(file,JSON.stringify({batches:[{date:"2026-12-20",items}]}));
 const {studio,counts}=fixture(t,{file,videoMedia:{status:id=>({video:id!=="video-2",cover:id!=="video-3"})}});
 assert.equal(studio.adminList().batches[0].items.length,1);
 const all=studio.videoArchive();assert.equal(all.total,15);assert.equal(all.items.length,12);assert.equal(all.pages,2);
 assert.equal(studio.videoArchive({page:2}).items.length,3);
 const fast=studio.videoArchive({provider:"veo-fast"});assert.equal(fast.total,4);assert(fast.items.every(i=>i.videoProvider==="veo-fast"));
 const brazil=studio.videoArchive({query:"BRAZIL"});assert.equal(brazil.total,1);assert.equal(brazil.items[0].id,"video-0");assert.equal(brazil.items[0].draft,undefined);assert.equal(brazil.items[0].recipeId,"NK-000123");assert.equal(brazil.items[0].publication,undefined);
 const missing=studio.videoArchive({query:"Dish 2"}).items[0];assert.equal(missing.localVideo,false);
 const remote=studio.videoArchive({query:"Dish 1",provider:"seedance"}).items.find(i=>i.id==="video-1");assert.equal(remote.videoUrl,"https://example.com/video");assert.equal(remote.localVideo,false);
 assert.throws(()=>studio.videoArchive({provider:"anything"}));assert.deepEqual(counts(),{submissions:0,published:0});
});

test("Reels preparation caption is exact and manual Instagram tracking does not publish or generate",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-reels-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,"state.json"),id="cartola";
 fs.writeFileSync(file,JSON.stringify({batches:[{date:"2026-12-24",items:[{id,dish:"Cartola",country:"Brazil",state:"published",videoProvider:"veo-fast",localVideo:true,publication:{recipeId:"NK-001690"},draft:{socialTitle:"Cartola",socialDescription:"Golden bananas and cheese.",hashtags:["#Brazil","#Cartola","#Dessert","#Banana","#NilisKitchen"]}}]}]}));
 const {studio,counts}=fixture(t,{file,videoMedia:{status:()=>({video:true,cover:true})}});
 const caption=studio.videoArchive().items[0].reelsCaption;
 assert.equal(caption,"Cartola\n\nGolden bananas and cheese.\n\n#Brazil #Cartola #Dessert #Banana #NilisKitchen");
 const marked=await studio.markInstagramPublished(id,true);assert.ok(marked.instagramPublishedAt);assert.equal(studio.videoArchive().items[0].instagramPublishedAt,marked.instagramPublishedAt);
 assert.equal((await studio.markInstagramPublished(id,true)).instagramPublishedAt,marked.instagramPublishedAt);
 assert.equal((await studio.markInstagramPublished(id,false)).instagramPublishedAt,null);
 assert.equal(studio.videoArchive().items[0].recipeId,"NK-001690");assert.deepEqual(counts(),{submissions:0,published:0});
 await assert.rejects(studio.markInstagramPublished(id,"true"));
});

test("Omni and Runway require separate approval, correct reference, no publish before review",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-partner-studio-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const archived=new Set(),calls=[];let configured=false;
 const mock=kind=>({configured:()=>configured,submit:async input=>{calls.push([kind,input]);return{id:kind};},status:async()=>({status:"succeeded",videoBytes:Buffer.from("mp4")})});
 const framePath=id=>path.join(dir,id+".frame"),photoPath=id=>path.join(dir,id+".jpg");
 const q=createVideoQueue({file:path.join(dir,"queue.json"),provider:{configured:()=>true,submit:()=>assert.fail("wrong provider")},omniProvider:mock("omni"),runwayProvider:mock("runway"),referencePhoto:id=>fs.readFileSync(photoPath(id)),referenceFrame:id=>fs.readFileSync(framePath(id)),archiveVeo:async id=>archived.add(id)});
 const {studio,counts}=fixture(t,{chatMode:true,queue:q,veoNewAllowed:false,veoConfigured:()=>true,partnerConfigured:()=>configured,framePath,saveFrame:async(id,bytes)=>fs.writeFileSync(framePath(id),bytes),photoPath,savePhoto:async(id,bytes)=>fs.writeFileSync(photoPath(id),bytes),videoMedia:{status:id=>({video:archived.has(id),cover:archived.has(id)})}});
 const p={...chatPackage(),date:"2026-12-24"};p.items.forEach(i=>i.videoPrompt=validMaster());
 const b=await studio.importBridgePackage({payload:p,photos:new Map(p.items.map(i=>[i.photoFile,Buffer.from("photo")])),commit:"a".repeat(40)});
 const [a,r]=b.items;
 await assert.rejects(studio.approveVeo(a.id),/not configured/);
 await assert.rejects(studio.approvePartner(a.id,"omni","Cook gently"),/not configured/);
 configured=true;
 await assert.rejects(studio.approvePartner(r.id,"runway","Cook gently"),/frame required/);
 await studio.attachRunwayFrame(r.id,Buffer.from("chef"));
 await studio.approvePartner(a.id,"omni","Cook gently");await studio.approvePartner(r.id,"runway","Cook gently");
 await assert.rejects(studio.attachRunwayFrame(r.id,Buffer.from("other")),/Not proposed/);
 await assert.rejects(studio.approvePartner(r.id,"omni","Cook gently"),/Not proposed/);
 assert.equal(calls.length,0);await studio.tick();assert.equal(calls.length,2);
 assert.deepEqual(calls.map(([kind,input])=>[kind,input.referencePhoto.toString()]),[["omni","photo"],["runway","chef"]]);
 await studio.tick();assert.equal(counts().published,0);
 const items=studio.list().batches[0].items;assert.equal(items[0].state,"review");assert.equal(items[1].state,"review");assert.equal(items[0].videoPrompt,validMaster());
 assert.equal(studio.videoArchive({provider:"omni"}).total,1);
 await studio.approveVideo(a.id);assert.equal(counts().published,1);
});

test("cancelled video restores choice without charging; switching from archived Gemini to Seedance retires old media",async t=>{
 let retired=0;
 const {studio,counts}=fixture(t,{chatMode:true,savePhoto:async()=>true,videoMedia:{store:async()=>{},retire:()=>({id:"retired-"+(++retired),rollback(){retired--;}})}});
 const p=chatPackage();p.items[0].videoPrompt=validMaster();
 const b=await studio.importChatPackage(p),id=b.items[0].id;
 await studio.attachPhoto(id,Buffer.from("photo"));await studio.approveGemini(id);await studio.attachVideo(id,Buffer.from("old"));
 await studio.cancelPart(id,"video");await studio.tick();
 assert.equal(counts().submissions,0);assert.equal(retired,0);
 const cancelled=studio.list().batches[0].items[0];assert.equal(cancelled.state,"recipe_review");assert.equal(cancelled.videoCancelled,true);
 await studio.approveDish(id);const next=studio.list().batches[0].items[0];
 assert.equal(next.state,"approved");assert.equal(next.videoCancelled,undefined);assert.equal(next.localVideo,undefined);assert.equal(next.previousAttempts[0].archive,"retired-1");
 assert.equal(counts().submissions,0);await assert.rejects(studio.approveDish(id),/Not proposed/);
 await studio.tick();assert.equal(counts().submissions,1);
});
test("cancelled photo reopens upload, preserves previous video, and restores previous bytes on failed replacement",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-photo-recovery-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const photoPath=id=>path.join(dir,id+".jpg");const {studio,counts}=fixture(t,{chatMode:true,photoPath,savePhoto:async(id,bytes)=>{if(bytes.toString()==="bad")throw Error("Invalid photo");fs.writeFileSync(photoPath(id),bytes,{flag:"wx"});}});
 const p=chatPackage();p.items[0].videoPrompt=validMaster();const b=await studio.importChatPackage(p),id=b.items[0].id;
 await studio.attachPhoto(id,Buffer.from("before"));await studio.approveDish(id);await studio.tick();
 await assert.rejects(studio.cancelPart(id,"photo"),/Cannot cancel/);await studio.tick();await studio.cancelPart(id,"photo");
 assert.throws(()=>studio.photoFile(id),/Photo unavailable/);await assert.rejects(studio.approveVideo(id),/photo required/);
 await assert.rejects(studio.attachPhoto(id,Buffer.from("bad")),/Invalid photo/);assert.equal(fs.readFileSync(photoPath(id),"utf8"),"before");
 await studio.attachPhoto(id,Buffer.from("after"));assert.equal(fs.readFileSync(studio.photoFile(id),"utf8"),"after");
 assert.equal(fs.readdirSync(dir).filter(x=>x.includes(".previous-")).length,1);assert.equal(counts().submissions,1);
 await studio.approveVideo(id);await assert.rejects(studio.cancelPart(id,"photo"),/Cannot cancel/);
});
test("recipe cancellation opens a validated independent edit, including when video also cancelled",async t=>{
 const {studio,counts}=fixture(t,{chatMode:true,savePhoto:async()=>true});
 const p=chatPackage();p.items[0].videoPrompt=validMaster();const b=await studio.importChatPackage(p),id=b.items[0].id;
 await studio.attachPhoto(id,Buffer.from("photo"));await studio.approveGemini(id);
 await studio.cancelPart(id,"recipe");await studio.cancelPart(id,"video");assert.equal(studio.list().batches[0].items[0].state,"recipe_review");
 await assert.rejects(studio.approveVideo(id),/Video not ready/);
 const draft=studio.list().batches[0].items[0].draft;
 await assert.rejects(studio.restoreRecipe(id,{...draft,hashtags:["#wrong"]}),/Invalid ChatGPT package social copy/);
 await assert.rejects(studio.restoreRecipe(id,{...draft,"Tür":"changed"}),/Invalid ChatGPT package recipe/);
 await studio.restoreRecipe(id,{...draft,"Tarif Adımları":"Corrected method"});
 const current=studio.list().batches[0].items[0];assert.equal(current.recipeCancelled,false);assert.equal(current.videoCancelled,true);assert.equal(current.draft["Tarif Adımları"],"Corrected method");assert.equal(current.previousDraft["Tarif Adımları"],draft["Tarif Adımları"]);
 assert.equal(studio.adminList().batches[0].items[0].previousDraft,undefined);assert.equal(counts().submissions,0);
 await studio.approveVideo(id);assert.equal(counts().published,1);
 await assert.rejects(studio.restoreRecipe(id,draft),/Recipe editing unavailable/);
});
test("Admin recovery controls and collapsed recent history match backend routes",()=>{
 const html=fs.readFileSync(new URL("../admin.html",import.meta.url),"utf8");
 assert.match(html,/const chooseVideo=i\.state==="proposed"\|\|\(i\.state==="recipe_review"&&i\.videoCancelled\)/);
 assert.match(html,/act\(i\.id,"cancel-part",\{part:"photo"\}\)/);
 assert.match(html,/act\(i\.id,"recipe-draft",\{draft\}\)/);
 assert.match(html,/const recent=node\("details"\);recent\.dataset\.recentCompleted/);
 assert.match(html,/recentOpen=false/);assert.match(html,/Son 24 saat yemekler/);
});

test("chat bridge imports supplemental Runway opening frame atomically and uses prepared prompt",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-ready-frame-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const framePath=id=>path.join(dir,id+".frame"),photoPath=id=>path.join(dir,id+".jpg");
 const {studio,counts}=fixture(t,{chatMode:true,partnerConfigured:()=>true,framePath,saveFrame:async(id,b)=>fs.writeFileSync(framePath(id),b,{flag:"wx"}),photoPath,savePhoto:async(id,b)=>fs.writeFileSync(photoPath(id),b,{flag:"wx"})});
 const p={...chatPackage(),date:"2026-12-24"};p.items=p.items.slice(0,1);p.items[0].videoPrompt=validMaster();p.items[0].runwayFrameFile="opening.png";p.items[0].providerActions={runway:"Fry the food and plate it",omni:"Prepare and cook the dish"};
 const photos=new Map([[p.items[0].photoFile,Buffer.from("food")],["opening.png",Buffer.from("frame")]]);
 await assert.rejects(studio.importBridgePackage({payload:p,photos:new Map([[p.items[0].photoFile,Buffer.from("food")]]),commit:"a".repeat(40)}),/Invalid bridge photo set/);
 const b=await studio.importBridgePackage({payload:p,photos,commit:"a".repeat(40)}),id=b.items[0].id;
 const item=studio.adminList().batches[0].items[0];assert.equal(item.runwayFrameReady,true);assert.equal(item.providerActionDefaults.runway,"Fry the food and plate it");assert.equal(fs.readFileSync(framePath(id),"utf8"),"frame");
 assert.equal(counts().submissions,0);await studio.approvePartner(id,"runway");assert.equal(studio.list().batches[0].items[0].state,"approved");assert.equal(counts().submissions,0);
});
