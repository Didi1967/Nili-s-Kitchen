import test from "node:test";
import assert from "node:assert/strict";
import {enrichApprovedCard,servingCalories,masterIndex} from "./standard-card-metadata.mjs";
const id="NK-000001",raw={id:"r1",importRecipeId:id,status:"approved",difficulty:""};
const src={name:"Test",ingredients:"100 g un",steps:"Karıştır"};
function index(decision="Onaylandı"){
 const main={"Recipe ID":id,Zorluk:"Orta",Alerjen:"Süt","Porsiyon Başına Kalori":"250 kcal","Kaynak URL":"https://example.org/recipe"};
 const extra={"Recipe ID":id,"Servis Önerisi":"Pilav ile"};
 const row=[id,"r1",src.name,"","","","","",src.ingredients,src.steps,"","","","","Evet"];
 return {main:new Map([[id,main]]),extra:new Map([[id,extra]]),qc:new Map([[id,{"Editör Kararı":decision}]]),transfer:new Map([[id,row]])};
}
test("approved exact source fills missing fields without mutating catalog",()=>{
 const data=enrichApprovedCard(raw,index(),src);
 assert.equal(data.difficulty,"Orta");assert.equal(data.allergens,"Süt");assert.equal(data.caloriesPerServing,250);assert.equal(data.servingSuggestion,"Pilav ile");assert.equal(raw.difficulty,"");assert.equal(raw.caloriesPerServing,undefined);
 assert.equal(enrichApprovedCard({...raw,difficulty:"Zor",kcalPerServing:300},index(),src).difficulty,"Zor");
 assert.equal(enrichApprovedCard({...raw,kcalPerServing:300},index(),src).caloriesPerServing,undefined);
});
test("pending, mismatched identity or source and unpublished entries never enrich",()=>{
 for(const [r,i,s] of [[raw,index("Bekliyor"),src],[{...raw,id:"other"},index(),src],[raw,index(),{...src,steps:"Changed"}],[{...raw,publishEnabled:false},index(),src],[{...raw,status:"pending_review"},index(),src]])assert.equal(enrichApprovedCard(r,i,s),r);
 const i=index();i.qc.set(id,null);assert.equal(enrichApprovedCard(raw,i,src),raw);
});
test("only explicit numerical per-serving calories; conflicting values are omitted",()=>{
 for(const v of ["250–300","250 kJ","unknown","1 cup","215 kcal/100g"])assert.equal(servingCalories(v),"");
 assert.equal(servingCalories("250,5 kcal"),250.5);
 const i=index();i.extra.get(id)["kcal per serving"]="300";assert.equal(enrichApprovedCard(raw,i,src).caloriesPerServing,undefined);
 const j=index();delete j.main.get(id)["Porsiyon Başına Kalori"];j.main.get(id).Kalori=250;assert.equal(enrichApprovedCard(raw,j,src).caloriesPerServing,undefined);
});
test("row three header and duplicate recipe IDs fail closed",()=>{
 const i=index(), rows={"Tarifler":[i.main.get(id),i.main.get(id)],"Ek İçerikler":[i.extra.get(id)],"Kalite Kontrol":[{"Recipe ID":id,"Editör Kararı":"Onaylandı"}],"Sisteme Aktarım":[["Recipe ID"],i.transfer.get(id)]};
 const xlsx={utils:{sheet_to_json:(sheet,opts)=>{assert.equal(opts.range,2);return sheet;}}};
 const parsed=masterIndex(xlsx,{Sheets:rows});assert.equal(parsed.main.get(id),null);assert.equal(enrichApprovedCard(raw,parsed,src),raw);
});
