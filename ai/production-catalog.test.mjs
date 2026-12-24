import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {HEADERS} from "./professional-recipe.mjs";
import {createCatalogGuard,workbookHistory,titleKey} from "./production-catalog.mjs";

function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-catalog-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const pending=path.join(dir,"pending.json"),approved=path.join(dir,"approved.json"),catalog=path.join(dir,"catalog.json");
 fs.writeFileSync(pending,JSON.stringify([{title:"Pending dish"}]));fs.writeFileSync(approved,JSON.stringify([{title:"Approved dish"}]));fs.writeFileSync(catalog,JSON.stringify([{title:"Catalog dish"}]));
 const newRow=HEADERS.map(k=>({"Orijinal Ad":"New dish","Türkçe Ad":"Yeni yemek","Ana Ülke":"Türkiye"}[k]??""));
 const workbook={Sheets:{
  "Tarifler":[["Orijinal Ad","Türkçe Ad","Ana Ülke"],["Crêpes Suzette","Krep Suzette","France"]],
  "Yeni Tarif Yükleme":[HEADERS,newRow],
  "Sisteme Aktarım":[["Yemek Adı","Ülke / Bölge / Mutfak"],["Transfer dish","Italy"]],
  "Harici Tarif Arşivi":[["Harici Tarif Başlığı","Ülke / Bölge","Mutfak"],["Archive dish","Spain","Spanish"]]
 }};
 const xlsx={readFile:()=>workbook,utils:{sheet_to_json:s=>s.map(r=>[...r])}};
 return {pending,approved,catalog,workbook,xlsx,guard:createCatalogGuard({masterFile:"mock",xlsx,files:[pending,approved,catalog]})};
}
test("catalog checks all four worksheets and live files",t=>{
 const {guard}=fixture(t);
 for(const dish of ["crepes-suzette","Krep Suzette","Yeni yemek","Transfer dish","Archive dish","Pending dish","Approved dish","Catalog dish"])assert.equal(guard.checkDuplicate({dish}),true,dish);
 assert.equal(guard.checkDuplicate({dish:"Unique recipe"}),false);
 assert.equal(guard.checkDuplicate({dish:"Unique recipe",draft:{"Türkçe Ad":"Pending dish"}}),true);
 assert.equal(titleKey("İçli Köfte"),titleKey("icli-kofte"));
});
test("fail closed on missing data and changed column layout",t=>{
 const {guard,workbook,pending}=fixture(t);fs.unlinkSync(pending);assert.throws(()=>guard.checkDuplicate({dish:"Unknown"}));
 workbook.Sheets["Yeni Tarif Yükleme"][0]=HEADERS.slice(1);assert.throws(()=>guard.history());
});
test("empty master cannot certify a new dish",t=>{
 const {workbook,xlsx}=fixture(t);workbook.Sheets.Tarifler.pop();assert.throws(()=>workbookHistory(workbook,xlsx));
});
