import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createProductionIntegration} from "./production-integration.mjs";
import {HEADERS} from "./professional-recipe.mjs";
import {KITCHEN_SETTING_V3,KITCHEN_NEGATIVE,LOGO_BRANDING_V3,LOGO_NEGATIVE,CAMERA_V3,TIMELINE_V3,CONTINUITY_V3,NEGATIVE_V3} from "./video-master-prompt.mjs";
test("production integration completes two approvals, photo, workbook and protected publish",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-integration-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const mediaDir=path.join(dir,"media");fs.mkdirSync(mediaDir);const live=path.join(dir,"approved.json");fs.writeFileSync(live,"[]");
 const workbook={Sheets:{"Tarifler":[["Orijinal Ad","Türkçe Ad","Ana Ülke"],["Old meal","Eski yemek","Türkiye"]],"Yeni Tarif Yükleme":[HEADERS],"Sisteme Aktarım":[["Yemek Adı","Ülke / Bölge / Mutfak"]],"Harici Tarif Arşivi":[["Harici Tarif Başlığı","Ülke / Bölge","Mutfak"]]}};
 const xlsx={readFile:()=>workbook,utils:{sheet_to_json:s=>s.map(r=>[...r]),book_new:()=>({}),aoa_to_sheet:r=>r,book_append_sheet:(w,s,n)=>w[n]=s},write:w=>Buffer.from(JSON.stringify(w))};
 const fields=Object.fromEntries(HEADERS.map(k=>[k,"Test "+k]));fields["Zorluk"]="Orta";
 const codes=["TR","FR","IT","JP","BR","DE","VN","MX","AT"];
 const candidates=codes.map((countryCode,i)=>({dish:"Unique dish "+i,country:"Country "+i,countryCode}));
 const client={chat:{completions:{create:async req=>{
  const system=req.messages[0].content;
  const result=system.startsWith("Select")?{items:candidates}:system.startsWith("Generate")?{fields,socialTitle:"Dish",socialDescription:"Description",hashtags:["#a","#b","#c","#d","#e"]}:{prompt:("CHEF — MANDATORY:\n30–35 female chef, Image 1 logo left chest, name right chest, right upper sleeve, head completely uncovered, hair tied back, short unpolished nails, natural makeup, no headscarf.\nFORMAT:\n8-second 9:16 "+CAMERA_V3+"\nSETTING:\n"+KITCHEN_SETTING_V3+"\nINGREDIENTS:\nFood.\nTIMELINE:\n"+TIMELINE_V3+"\nCONTINUITY:\n"+CONTINUITY_V3+"\nPHYSICAL REALISM:\nRealistic.\nAUTHENTICITY:\nRegional.\nBRANDING:\n"+LOGO_BRANDING_V3+"\nNEGATIVE PROMPT:\n"+KITCHEN_NEGATIVE+" "+LOGO_NEGATIVE+" "+NEGATIVE_V3+"\nAUDIO:\nNatural.\nFINAL FRAME:\nImage 2 finished dish. ").padEnd(4600,"x")};
  return {choices:[{message:{content:JSON.stringify(result)}}]};
 }}},images:{generate:async()=>({data:[{b64_json:Buffer.from("photo").toString("base64")}]})}};
 const sharp=()=>({rotate(){return this},resize(){return this},jpeg(){return this},async toBuffer(){return Buffer.from("jpeg")}});
 let submits=0;
 const provider={configured:()=>true,submit:async()=>{submits++;return{id:"task"}},status:async()=>({status:"succeeded",videoUrl:"https://example.com/v.mp4"})};
 const readApproved=()=>JSON.parse(fs.readFileSync(live,"utf8"));
 const {studio,exportBatch}=createProductionIntegration({xlsx,sharp,client,model:"mock",imageModel:"mock",provider,privateDir:path.join(dir,"private"),masterFile:"mock",catalogFiles:[live],mediaDir,
 archiveDownload:null,buildRecipe:(row,headers)=>{const r=Object.fromEntries(headers.map((h,i)=>[h,row[i]]));return {title:r["Türkçe Ad"],mediaUrl:r["Fotoğraf"]}},
 readApproved,writeApproved:rows=>fs.writeFileSync(live,JSON.stringify(rows)),nextRecipeId:()=>"NK0001"});
 const b=await studio.propose();assert.equal(b.items.length,9);const id=b.items[0].id;
 assert.equal(submits,0);await assert.rejects(studio.approveVideo(id));
 await studio.approveDish(id);await studio.tick();await studio.tick();
 assert.equal(submits,1);assert.equal(readApproved().length,0);assert.equal(studio.list().batches[0].items[0].photoReady,true);
 const data=JSON.parse(exportBatch(b.date));assert.deepEqual(data["Yeni Tarif Yükleme"][2],HEADERS);assert.equal(data["Yeni Tarif Yükleme"][3][40],"Hayır");
 await studio.approveVideo(id);const rows=readApproved();assert.equal(rows.length,1);assert.equal(rows[0].publishEnabled,true);assert.equal(rows[0].importRecipeId,"NK0001");assert.ok(fs.existsSync(path.join(mediaDir,"ai-production-"+id+".jpg")));
 await assert.rejects(studio.approveVideo(id));assert.equal(readApproved().length,1);
});

import {productionErrorCode,mountProductionRoutes} from "./production-routes.mjs";
test("production failure reports safe diagnostic without leaking provider contents",async()=>{
 assert.equal(productionErrorCode(Error("Not enough unique dishes")),"INSUFFICIENT_NEW_DISHES");
 assert.equal(productionErrorCode(Object.assign(Error("secret-provider-response"),{status:429})),"PROVIDER_HTTP_429");
 const routes=new Map(),messages=[];
 const cancel=mountProductionRoutes({get:(p,h)=>routes.set(p,h),post:(p,h)=>routes.set(p,h)},{studio:{propose:async()=>{throw Object.assign(Error("secret-provider-response"),{status:429})}},onError:s=>messages.push(s)});
 let output,code;const res={setHeader(){},status(v){code=v;return this},json(v){output=v}};
 await routes.get("/admin/ai/production/propose")({},res);cancel();
 assert.equal(code,409);assert.equal(output.code,"PROVIDER_HTTP_429");
 assert.equal(JSON.stringify({output,messages}).includes("secret-provider-response"),false);
});
