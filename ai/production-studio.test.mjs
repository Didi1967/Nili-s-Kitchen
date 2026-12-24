import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createProductionStudio} from "./production-studio.mjs";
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
 assert.equal(attempts,9);assert.ok(studio.list().batches[0].items.every(i=>i.previewState==="attention"));
 await studio.queuePreviews(b.date);await studio.tick();assert.equal(attempts,10);
});
