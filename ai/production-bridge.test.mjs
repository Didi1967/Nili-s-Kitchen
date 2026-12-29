import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createProductionBridge} from "./production-bridge.mjs";
import {CHAT_FIELDS} from "./production-chat-package.mjs";
function fixture({isPrivate=true,tamper=false,approved=true,stale=false,count=9,frame=false}={}){
 const commit="1".repeat(40),tree="2".repeat(40),calls=[],imported=[],entries=[],blobs=new Map();
 const payload={version:1,date:stale?"2026-12-23":"2026-12-24",approval:approved?"chat-approved":"draft",items:["TR","IT","FR","JP","MX","GB","PE","KR","AU"].map((countryCode,i)=>({
 dish:"Dish "+i,country:"Country "+i,countryCode,photoFile:"dish-"+i+".jpg",preview:{description:"Description",ingredients:"Ingredients",regionalNote:"Region"},
 draft:{...Object.fromEntries(CHAT_FIELDS.map(k=>[k,"Content"])),"Türkçe Ad":"Türkçe "+i,"Zorluk":"Orta",socialTitle:"Title",socialDescription:"Description",hashtags:["#a","#b","#c","#d","#e"]},videoPrompt:"x".repeat(4600)
 })).slice(0,count)};
 function add(path,data){const sha=createHash("sha1").update("blob "+data.length+"\0").update(data).digest("hex");entries.push({path,sha,size:data.length,type:"blob",mode:"100644"});blobs.set(sha,{sha,encoding:"base64",content:data.toString("base64")});return sha;}
 if(frame)payload.items[0].runwayFrameFile="opening.jpg";
 add("nili-package.json",Buffer.from(JSON.stringify(payload)));
 if(frame)add("photos/opening.jpg",Buffer.from("opening"));
 for(const i of payload.items){const sha=add("photos/"+i.photoFile,Buffer.from(i.photoFile));if(tamper&&i===payload.items[8])blobs.get(sha).content=Buffer.from("tampered").toString("base64");}
 let batches=[];
 const studio={list:()=>({batches}),importBridgePackage:async packet=>{imported.push(packet);batches=[{bridgeCommit:packet.commit}];}};
 const root="https://api.github.com/repos/owner/private-mailbox";
 const fetchImpl=async(url,options)=>{
  assert.equal(options.headers.Authorization,"Bearer test-only");assert.equal(options.redirect,"error");calls.push(url);
  const route=url.slice(root.length);
  const data=route===""?{private:isPrivate,visibility:isPrivate?"private":"public",full_name:"owner/private-mailbox"}:
   route==="/git/ref/heads/main"?{object:{type:"commit",sha:commit}}:
   route==="/git/commits/"+commit?{tree:{sha:tree}}:
   route==="/git/trees/"+tree+"?recursive=1"?{tree:entries,truncated:false}:blobs.get(route.split("/").at(-1));
  return new Response(JSON.stringify(data),{status:200});
 };
 const bridge=createProductionBridge({studio,repo:"owner/private-mailbox",token:"test-only",enabled:true,chatMode:true,conversationUrl:"https://chatgpt.com/c/abc-123",fetchImpl,clock:()=>new Date("2026-12-24T05:00:00Z")});
 return {bridge,calls,imported};
}
test("private immutable commit is verified, all photos received and commit never reimports",async()=>{
 const {bridge,imported,calls}=fixture();await bridge.tick();assert.equal(bridge.status().state,"ready");assert.equal(imported.length,1);assert.equal(imported[0].photos.size,9);
 assert.equal(bridge.status().conversationUrl,"https://chatgpt.com/c/abc-123");assert.ok(!JSON.stringify(bridge.status()).includes("test-only"));
 const n=calls.length;await bridge.tick();assert.equal(imported.length,1);assert.equal(calls.length,n+2);
});
test("public repository fails closed before retrieving any manifest",async()=>{
 const {bridge,imported,calls}=fixture({isPrivate:false});await bridge.tick();assert.equal(bridge.status().code,"BRIDGE_NOT_PRIVATE");assert.equal(calls.length,1);assert.equal(imported.length,0);
});
test("checksum failure does not submit partial batch; requires explicit retry or new commit",async()=>{
 const {bridge,imported,calls}=fixture({tamper:true});await bridge.tick();assert.equal(bridge.status().code,"BRIDGE_CHECKSUM");assert.equal(imported.length,0);
 const n=calls.length;await bridge.tick();assert.equal(calls.length,n+2);assert.equal(imported.length,0);
});
test("no approval or wrong local date never imports",async()=>{
 for(const params of [{approved:false},{stale:true}]){const {bridge,imported}=fixture(params);await bridge.tick();assert.equal(bridge.status().state,"waiting");assert.equal(imported.length,0);}
});

test("bridge accepts a selected three-meal package and imports exactly three photos",async()=>{const {bridge,imported}=fixture({count:3});await bridge.tick();assert.equal(bridge.status().state,"ready");assert.equal(imported[0].photos.size,3);assert.equal(imported[0].payload.items.length,3);});

test("manual retry starts one immediate import; concurrent retry does not duplicate",async()=>{const {bridge,calls,imported}=fixture();const state=bridge.retry();assert.equal(state.state,"checking");assert.equal(bridge.retry().state,"checking");for(let i=0;i<100&&bridge.status().state!=="ready";i++)await new Promise(r=>setTimeout(r,5));assert.equal(bridge.status().state,"ready");assert.equal(imported.length,1);assert.ok(calls.length>0);});

test("opening frame is retrieved with its selected meal",async()=>{const {bridge,imported}=fixture({count:1,frame:true});await bridge.tick();assert.equal(bridge.status().state,"ready");assert.equal(imported[0].photos.size,2);assert.equal(imported[0].photos.get("opening.jpg").toString(),"opening");});
