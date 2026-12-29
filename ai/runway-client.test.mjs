import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createRunway,partnerPrompt,partnerPromptText,automaticPartnerAction,partnerActionLimit} from "./runway-client.mjs";
import {createVideoQueue} from "./video-queue.mjs";
import {approvedRunwayUrl} from "./public-recipe-video.mjs";

const id="01234567-89ab-4def-8abc-0123456789ab";
const item={dish:"Cartola",country:"Brazil"};
const action="Fry banana slices and brown the cheese, then layer and dust with cinnamon.";
const photo=Buffer.from("jpeg");
function mock(kind){
 const requests=[];
 const opts={kind,enabled:true,paidApproved:true,apiKey:"mock",sharp:()=>({png:()=>({toBuffer:async()=>Buffer.from("logo")})}),logo:()=>Buffer.from("webp"),download:async url=>{assert.equal(url,"https://dnznrvs05pmza.cloudfront.net/result.mp4");return Buffer.from("mp4");},fetchImpl:async(url,o)=>{requests.push({url,method:o.method,headers:o.headers,body:o.body&&JSON.parse(o.body)});return {ok:true,json:async()=>o.method==="POST"?{id}:{status:"SUCCEEDED",output:["https://dnznrvs05pmza.cloudfront.net/result.mp4"]}};}};
 return {opts,requests,client:createRunway(opts)};
}
test("Omni submits 8s 720p with original logo and finished dish and polls existing task even when paid approval off",async()=>{
 const {opts,requests,client}=mock("omni"),prompt=partnerPrompt(item,"omni",action);
 await assert.rejects(createRunway({...opts,paidApproved:false}).submit({prompt,referencePhoto:photo}),/not configured/);
 assert.equal(requests.length,0);
 assert.deepEqual(await client.submit({prompt,referencePhoto:photo}),{id});
 assert.equal(requests[0].url,"https://api.dev.runwayml.com/v1/text_to_video");
 const b=requests[0].body;
 assert.equal(b.model,"gemini_omni_flash_1.2");assert.equal(b.duration,8);assert.equal(b.ratio,"720:1280");
 assert.deepEqual(b.references,[{uri:"data:image/png;base64,bG9nbw=="},{uri:"data:image/jpeg;base64,anBlZw=="}]);assert.equal(requests[0].headers["X-Runway-Version"],"2024-11-06");
 assert.match(prompt,/7.0–8.0s/);assert.match(prompt,/logo only once on left chest/);
 assert.deepEqual(await createRunway({...opts,paidApproved:false}).status(id),{status:"succeeded",videoBytes:Buffer.from("mp4")});
});
test("Legacy Runway 10s prompt is adjusted on a new submission only",async()=>{
 const {client,requests}=mock("runway");
 const old=partnerPrompt(item,"runway",action).replace("identity. 8s. ","identity. 10s. ").replace("7.0–8.0s exclusively stunning","8.0–10.0s exclusively stunning");
 await client.submit({prompt:old,referencePhoto:photo});
 const b=requests[0].body;assert.equal(b.duration,8);assert.match(b.promptText,/identity\. 8s\./);assert.match(b.promptText,/6.0–8.0s/);assert(!b.promptText.includes("10.0s"));
});
test("Runway uses only opening frame, 8s and prompt <=1000",async()=>{
 const {client,requests}=mock("runway"),prompt=partnerPrompt(item,"runway",action);
 assert(prompt.length<=1000);assert.match(prompt,/7.0–8.0s/);assert.match(prompt,/Straight-on eye-level frontal camera/);assert.match(prompt,/physically added/);assert.throws(()=>partnerPrompt(item,"runway","a".repeat(1000)),/too long/);
 await client.submit({prompt,referencePhoto:photo});
 const b=requests[0].body;assert.equal(b.model,"gen4_turbo");assert.equal(b.duration,8);assert.equal(b.ratio,"720:1280");assert.equal(b.promptImage,"data:image/jpeg;base64,anBlZw==");assert(!("references" in b));
});
test("queue uses correct reference and archives once, no second paid submission",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-runway-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {client,requests}=mock("runway");let archives=0;
 const q=createVideoQueue({file:path.join(dir,"queue.json"),provider:{configured:()=>true,submit:()=>assert.fail("wrong provider")},runwayProvider:client,referencePhoto:()=>assert.fail("wrong photo"),referenceFrame:()=>photo,archiveVeo:async(ref,bytes)=>{assert.equal(ref,id);assert.equal(bytes.toString(),"mp4");archives++;}});
 const job=q.enqueue(partnerPrompt(item,"runway",action),{provider:"runway",referenceId:id});
 await q.submit(job.id);await assert.rejects(q.submit(job.id));const done=await q.refresh(job.id);assert(done.archived);assert.equal(archives,1);assert.equal(requests.filter(x=>x.method==="POST").length,1);
});
test("Runway media refuses arbitrary URLs and untrusted CloudFront hosts",()=>{
 assert.equal(approvedRunwayUrl("https://dnznrvs05pmza.cloudfront.net/out.mp4").protocol,"https:");
 for(const u of ["https://evil.cloudfront.net/out","http://dnznrvs05pmza.cloudfront.net/out","https://dnznrvs05pmza.cloudfront.net.evil.com/out","https://localhost/out"])assert.throws(()=>approvedRunwayUrl(u));
});
test("successful generation with inaccessible media remains a completed provider task for manual recovery",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-runway-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {opts,requests}=mock("omni");
 const client=createRunway({...opts,download:async()=>{throw Error("network");}});
 const q=createVideoQueue({file:path.join(dir,"queue.json"),omniProvider:client,referencePhoto:()=>photo,archiveVeo:async()=>assert.fail("missing bytes")});
 const j=q.enqueue(partnerPrompt(item,"omni",action),{provider:"omni",referenceId:id});
 await q.submit(j.id);const result=await q.refresh(j.id);
 assert.equal(result.state,"succeeded");assert.equal(result.archived,false);assert.equal(result.problem,"PARTNER_ARCHIVE_FAILED");
 assert.equal(requests.filter(x=>x.method==="POST").length,1);
});

test("exact full provider prompt boundaries and matching Admin template",()=>{
 const longDish={dish:"A".repeat(200),country:"B".repeat(200)};
 const html=fs.readFileSync(new URL("../admin.html",import.meta.url),"utf8");
 const adminFunction=html.slice(html.indexOf("function partnerPromptText("),html.indexOf("const partnerPromptLimits=")).trim();
 const adminPrompt=new Function(adminFunction+"; return partnerPromptText;")();
 for(const kind of ["runway","omni"]){
  const sample=kind==="runway"?{dish:"Southern Chicken and Dumplings",country:"United States"}:longDish;
  const max=kind==="runway"?1000:4000;
  const length=partnerActionLimit(sample,kind);
  assert(length>0);const action="a".repeat(length);
  assert.equal(partnerPrompt(sample,kind,action).length,max);
  assert.equal(adminPrompt(sample,kind,action),partnerPromptText(sample,kind,action));
  assert.throws(()=>partnerPrompt(sample,kind,action+"a"),/too long/);
 }
});

test("prepared actions and legacy timeline are selected without API generation",()=>{const sample={dish:"Chislic",country:"US",videoPrompt:"TIMELINE:\n0.0–1.0s: Pour oil.\n1.0–4.0s: Fry lamb cubes; season with garlic salt.\n4.0–7.0s: Plate with crackers.\nCONTINUITY:"};for(const kind of ["runway","omni"]){const action=automaticPartnerAction(sample,kind);assert.match(action,/Fry lamb/);assert.match(action,/crackers/);assert(partnerPrompt(sample,kind,action).length<=(kind==="runway"?1000:4000));}assert.equal(automaticPartnerAction({...sample,providerActions:{runway:"Fry and plate lamb"}},"runway"),"Fry and plate lamb");});
