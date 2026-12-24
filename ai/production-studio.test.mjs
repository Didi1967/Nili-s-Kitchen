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


test("manual API mode requires explicit start and completes nine recipes, prompts and photos without Seedance",async t=>{
 const calls={menus:0,recipes:0,prompts:0,photos:0};
 const {studio,counts}=fixture(t,{manualApiMode:true,manualApiReady:true,previewEnabled:true,
 selectDishes:async()=>{calls.menus++;return Array.from({length:9},(_,i)=>({dish:"Dish "+i,country:"Country "+i,preview:{description:"Dish",ingredients:"Food",regionalNote:"Region"}}));},
 recipeClient:{generate:async ({dish})=>{calls.recipes++;return {"Türkçe Ad":dish+" Türkçe"};}},
 makePrompt:async()=>{calls.prompts++;return "x".repeat(4600);},
 generatePhoto:async()=>{calls.photos++;}});
 await studio.tick();assert.deepEqual(calls,{menus:0,recipes:0,prompts:0,photos:0});
 await assert.rejects(studio.propose(),/Manual start required/);
 const start=await studio.startManual();assert.deepEqual(await studio.startManual(),start);
 assert.equal(start.state,"queued");assert.equal(calls.menus,0);
 await studio.tick();const batch=studio.list().batches[0];assert.equal(batch.items.length,9);
 await assert.rejects(studio.approveDish(batch.items[1].id),/Preview required/);
 for(let j=0;j<10;j++)await studio.tick();
 assert.deepEqual(calls,{menus:1,recipes:9,prompts:9,photos:9});
 assert.equal(studio.list().manualRun.state,"ready");
 assert.ok(studio.list().batches[0].items.every(i=>i.draft&&i.videoPrompt&&i.photoReady));
 assert.equal(counts().submissions,0);assert.equal(counts().published,0);
 await studio.startManual();await studio.tick();assert.equal(calls.photos,9);
 await studio.approveDish(batch.items[0].id);await studio.tick();await studio.tick();
 assert.equal(counts().submissions,1);assert.equal(calls.recipes,9);assert.equal(calls.prompts,9);
 assert.equal(counts().published,0);await studio.approveVideo(batch.items[0].id);assert.equal(counts().published,1);
});
test("manual API failure stops paid calls; explicit retry resumes completed stages",async t=>{
 let menus=0,recipes=0,prompts=0,photos=0,fail=true;
 const {studio}=fixture(t,{manualApiMode:true,manualApiReady:true,
 selectDishes:async()=>{menus++;return Array.from({length:9},(_,i)=>({dish:"Dish "+i,country:"Country "+i,preview:{description:"Dish",ingredients:"Food",regionalNote:"Region"}}));},
 recipeClient:{generate:async({dish})=>{recipes++;return {"Türkçe Ad":dish+" Türkçe"};}},
 makePrompt:async()=>{prompts++;return "x".repeat(4600);},
 generatePhoto:async()=>{photos++;if(fail)throw Object.assign(Error("Your organization must be verified. private"),{status:403});}});
 await studio.startManual();await studio.tick();await studio.tick();
 assert.equal(studio.list().manualRun.code,"OPENAI_ORGANIZATION_VERIFICATION_REQUIRED");
 assert.deepEqual([menus,recipes,prompts,photos],[1,1,1,1]);
 assert.ok(!JSON.stringify(studio.list()).includes("private"));
 fail=false;await studio.startManual();await studio.tick();
 assert.deepEqual([menus,recipes,prompts,photos],[1,1,1,2]);
});
test("manual start fails closed without model configuration",async t=>{
 const {studio}=fixture(t,{manualApiMode:true,manualApiReady:false});
 await assert.rejects(studio.startManual(),/Manual API unavailable/);await studio.tick();assert.equal(studio.list().batches.length,0);
});
test("restart does not automatically repeat interrupted manual production",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-manual-resume-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,"state.json");fs.writeFileSync(file,JSON.stringify({batches:[],manualRun:{date:"2026-12-24",state:"running"}}));
 let calls=0;const {studio}=fixture(t,{file,manualApiMode:true,manualApiReady:true,selectDishes:async()=>{calls++;return [];}});
 await studio.tick();assert.equal(calls,0);assert.equal(studio.list().manualRun.code,"INTERRUPTED_MANUAL_RUN");
});
