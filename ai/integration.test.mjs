import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createModelArk} from "./modelark-client.mjs";
import {createVideoQueue} from "./video-queue.mjs";
import {createRecipeDraftClient} from "./recipe-draft-client.mjs";
test("ModelArk rejects invalid prompt without network",async()=>{
 const p=createModelArk({apiKey:"fake",model:"fake",fetchImpl:()=>{throw Error("unexpected network")}});
 await assert.rejects(p.submit({prompt:""}),/Invalid video prompt/);
});
test("queue persists and submits only once",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-ai-"));
 try{
 const file=path.join(dir,"queue.json");
 let calls=0;
 const provider={configured:()=>true,submit:async()=>{calls++;return {id:"task-1"}},status:async()=>({status:"succeeded",videoUrl:"https://example.com/video"})};
 let q=createVideoQueue({file,provider});
 const job=q.enqueue("Recipe video");
 q=createVideoQueue({file,provider});
 assert.equal(q.list()[0].state,"queued");
 await q.submit(job.id);
 await assert.rejects(q.submit(job.id));
 assert.equal(calls,1);
 assert.equal((await q.refresh(job.id)).state,"succeeded");
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("recipe draft rejects invalid provider output",async()=>{
 const client={chat:{completions:{create:async()=>({choices:[{message:{content:"{}"}}]})}}};
 await assert.rejects(createRecipeDraftClient({client,model:"fake"}).generate({dish:"Soup",country:"France"}),/Invalid recipe draft/);
});
