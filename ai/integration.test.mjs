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

import {validateMasterPrompt} from "./video-master-prompt.mjs";
function masterPrompt(){
 const head="Create exactly 8-second cooking film.\nCHEF — MANDATORY:\n30–35 year old female chef. Image 1 is original logo: left chest, name right chest, flag right upper sleeve. Head completely uncovered, hair tied back, short natural nails, no nail polish, natural makeup, no headscarf.\nFORMAT:\n9:16\nSETTING:\nKitchen\nINGREDIENTS:\nFood\nTIMELINE:\n0.0–6.0s: cooking. 6.0–8.0s: still plate.\nCONTINUITY:\nConsistent ingredients.\nPHYSICAL REALISM:\nVisible hands.\nAUTHENTICITY:\nRegional.\nBRANDING:\nOnly on jacket.\nNEGATIVE PROMPT:\nNo duplication.\nAUDIO:\nNatural kitchen ambience only, no music.\nFINAL FRAME:\nImage 2 is final dish reference. ";
 return (head+"Visible practical action and regional culinary preparation. ".repeat(100)).slice(0,4700).trim();
}
test("Seedance sends exact approved logo and optional food reference with explicit eight seconds",async()=>{
 let body,calls=0;
 const p=createModelArk({apiKey:"fake",model:"fake",fetchImpl:async(url,req)=>{calls++;body=JSON.parse(req.body);return {ok:true,json:async()=>({id:"test"})}}});
 const prompt=masterPrompt(),photo=Buffer.from([255,216,255,1,2,255,217]);
 validateMasterPrompt(prompt,{photoRequired:true});
 await p.submit({prompt,referencePhoto:photo});
 assert.equal(calls,1);assert.equal(body.duration,8);assert.equal(body.ratio,"9:16");assert.equal(body.resolution,"720p");assert.equal(body.watermark,false);
 assert.equal(body.content[0].text,prompt);
 assert.equal(body.content[1].role,"reference_image");
 assert.equal(body.content[1].image_url.url,"data:image/webp;base64,"+fs.readFileSync(new URL("./assets/nili-video-logo.webp",import.meta.url)).toString("base64"));
 assert.equal(body.content[2].image_url.url,"data:image/jpeg;base64,"+photo.toString("base64"));
 await assert.rejects(p.submit({prompt:"A legacy prompt"}));assert.equal(calls,1);
});
test("queue preflight blocks stale prompt without a paid provider call",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-video-"));
 try{
 let calls=0;
 const provider=createModelArk({apiKey:"fake",model:"fake",fetchImpl:async()=>{calls++;throw Error("unexpected")}});
 const q=createVideoQueue({file:path.join(dir,"q.json"),provider});
 const job=q.enqueue("Legacy prompt");
 const result=await q.submit(job.id);
 assert.equal(result.state,"failed");assert.equal(result.problem,"VIDEO_PREFLIGHT_FAILED");assert.equal(calls,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
