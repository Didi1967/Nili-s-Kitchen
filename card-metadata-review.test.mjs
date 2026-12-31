import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {scanReview,applyReview,mountCardMetadataReview} from "./card-metadata-review.mjs";
import {enrichApprovedCard} from "./standard-card-metadata.mjs";
const id="NK-000001",key="r1",raw={id:key,importRecipeId:id,status:"approved",title:"Test",adminIngredientsTr:"100 g un",adminInstructionsTr:"Karıştır",difficulty:"",sourceUrl:"",standardCardLanguages:{tr:{version:"standard-dynamic-v1"}},legacy:"keep"};
const source=r=>({name:r.title,ingredients:r.adminIngredientsTr,steps:r.adminInstructionsTr});
const safeUrl=v=>{try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password?u.href:"";}catch{return "";}};
function index(r=raw,decision="Bekliyor"){
 const {importRecipeId:id,id:key}=r,src=source(r);
 return {main:new Map([[id,{"Recipe ID":id,Zorluk:"Orta",Alerjen:"Süt","Porsiyon Başına Kalori":"250 kcal","Kaynak URL":"https://example.org/recipe"}]]),extra:new Map([[id,{"Recipe ID":id,"Servis Önerisi":"Pilav ile"}]]),qc:new Map([[id,{"Recipe ID":id,"Editör Kararı":decision}]]),transfer:new Map([[id,[id,key,src.name,"","","","","",src.ingredients,src.steps,"","","","","Evet"]]])};
}
const scan=(recipes=[raw],i=index())=>scanReview(recipes,i,source,safeUrl);
const choice=(s,fields)=>({id:s.candidates[0].id,revision:s.candidates[0].revision,fields});
test("pending data visible only for review, selected fields alone persist and are shown from JSON",()=>{
 const i=index(),s=scan([raw],i);
 assert.equal(enrichApprovedCard(raw,i,source(raw)),raw);
 assert.equal(s.counts.eligible,1);assert.equal(s.counts.missing.difficulty,1);
 assert.equal(Object.keys(s.candidates[0].available).length,5);
 const untouched={id:"r2",importRecipeId:"NK-000002",status:"approved"};
 const result=applyReview([raw,untouched],s,[choice(s,["difficulty","servingSuggestion"])],"2026-12-31T00:00:00Z");
 assert.equal(result.recipesUpdated,1);assert.equal(result.fieldsUpdated,2);
 const a=result.recipes[0];assert.equal(a.difficulty,"Orta");assert.equal(a.servingSuggestion,"Pilav ile");assert.equal(a.allergens,undefined);
 assert.equal(a.cardMetadataReview.difficulty.source,"professional-master");assert.equal(a.editorDecision,undefined);
 assert.equal(a.legacy,"keep");assert.equal(a.standardCardLanguages,raw.standardCardLanguages);
 assert.equal(result.recipes[1],untouched);assert.equal(raw.difficulty,"");
 assert.equal(scan([a],i).candidates[0].available.difficulty,undefined);
});
test("refuse stale selections, unknown fields, duplicate IDs and nonpending decisions",()=>{
 const s=scan();const good=choice(s,["difficulty"]);
 for(const items of [[{...good,revision:"old"}],[{...good,fields:["calories"]}],[good,good],[],[{...good,fields:["difficulty","difficulty"]}]]){
  assert.throws(()=>applyReview([raw],s,items,"now"));
 }
 assert.equal(scan([raw,{...raw,id:"other"}]).candidates.length,0);
 assert.equal(scan([raw],index(raw,"Reddedildi")).counts.blocked,1);
 assert.equal(scan([raw],index(raw,"Onaylandı")).counts.alreadyApproved,1);
 assert.equal(scan([{...raw,adminInstructionsTr:"changed"}]).counts.blocked,1);
 assert.equal(scan([{...raw,publishEnabled:false}]).counts.total,0);
});
test("current values protected, invalid and ambiguous calories and sources omitted",()=>{
 const i=index();i.main.get(id)["Kaynak URL"]="javascript:alert(1)";i.extra.get(id)["kcal per serving"]=300;
 const s=scan([{...raw,difficulty:"Zor",allergens:"Mevcut"}],i);
 assert.deepEqual(Object.keys(s.candidates[0].available),["servingSuggestion"]);
 assert.equal(s.counts.missing.difficulty,0);
});
test("routes require admin, validate server-side values, write once, and GET does not write",()=>{
 const i=index(),dir=fs.mkdtempSync(path.join(os.tmpdir(),"nk-metadata-review-")),file=path.join(dir,"master");fs.writeFileSync(file,"test");
 try{
  const workbook={Sheets:{"Tarifler":[i.main.get(id)],"Ek İçerikler":[i.extra.get(id)],"Kalite Kontrol":[i.qc.get(id)],"Sisteme Aktarım":[["Recipe ID"],i.transfer.get(id)]}};
  const xlsx={readFile:()=>workbook,utils:{sheet_to_json:sheet=>sheet}};
  const routes=new Map(),requireAdmin=()=>{},app={get:(p,...f)=>routes.set("get"+p,f),post:(p,...f)=>routes.set("post"+p,f)};
  let recipes=[raw],writes=0;
  mountCardMetadataReview(app,{requireAdmin,readRecipes:()=>recipes,writeRecipes:r=>{writes++;recipes=r},xlsx,file,source,safeUrl});
  const call=(method,p,req)=>{const f=routes.get(method+p);assert.equal(f[0],requireAdmin);const res={code:200,set(){},status(n){this.code=n;return this},json(data){return {code:this.code,data}}};return f[1](req,res)};
  const r=call("get","/admin/card-metadata-review",{query:{q:"NK-000001"}});assert.equal(r.code,200);assert.equal(r.data.rows.length,1);assert.equal(writes,0);assert.equal(r.data.rows[0].key,undefined);
  const row=r.data.rows[0],item={id:row.id,revision:row.revision,fields:["difficulty"]};
  const bad=call("post","/admin/card-metadata-review/approve",{body:{items:[{...item,fields:["bad"]}]}});
  assert.equal(bad.code,409);assert.equal(writes,0);
  assert.equal(call("post","/admin/card-metadata-review/approve",{body:{items:[item]}}).code,200);assert.equal(writes,1);
  assert.equal(call("post","/admin/card-metadata-review/approve",{body:{items:[item]}}).code,409);assert.equal(writes,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
