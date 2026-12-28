import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {HEADERS} from "./professional-recipe.mjs";
import {createProductionExcelSync} from "./production-excel-sync.mjs";
const py=process.env.NILI_EXCEL_PYTHON||"python3",helper=fileURLToPath(new URL("./sync-production-excel.py",import.meta.url));
test("Excel sync appends only 43-column intake rows, preserves other ZIP members, backups and idempotency",t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-excel-sync-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const master=path.join(dir,"master.xlsx"),backup=path.join(dir,"backups");
 const create=`import sys,json
from openpyxl import Workbook
from openpyxl.worksheet.table import Table
from openpyxl.styles import Font
w=Workbook();w.active.title="Tarifler";w.active["A4"]="Other recipe";w.active["B4"]="=2+2"
s=w.create_sheet("Yeni Tarif Yükleme");s.append(["Nili"]);s.append(["Yeni"]);s.append(json.loads(sys.argv[2]));s["A4"]="existing";s["B4"]="NK-0001";s["C4"]="Existing dish";s["D4"]="Eski yemek";s["AQ4"]="existing-key";s["A5"].font=Font(bold=True);s.add_table(Table(displayName="Intake",ref="A3:AQ4"));w.create_sheet("Sisteme Aktarım");w.create_sheet("Harici Tarif Arşivi");w.save(sys.argv[1])`;
 execFileSync(py,["-c",create,master,JSON.stringify(HEADERS)]);
 const origin=fs.readFileSync(master),row=HEADERS.map(()=> "");for(const [k,v] of [["Geçici ID","new"],["Recipe ID","NK-0002"],["Orijinal Ad","New meal"],["Türkçe Ad","Yeni yemek"],["Ana Ülke","Türkiye"],["Yayına Açık","Evet"],["System Key","new-key"],["Tarif Adımları","=literal\n2. mix"]])row[HEADERS.indexOf(k)]=v;
 function run(r,check=false){return JSON.parse(execFileSync(py,[helper,master,backup,...(check?["--check"]:[])],{input:JSON.stringify({headers:HEADERS,rows:r}),encoding:"utf8",stdio:["pipe","pipe","pipe"]}));}
 assert.equal(run([row],true).added,0);assert.deepEqual(fs.readFileSync(master),origin);assert(!fs.existsSync(backup));
 assert.equal(run([row]).added,1);assert.deepEqual(fs.readFileSync(path.join(backup,fs.readdirSync(backup)[0])),origin);
 const changed=fs.readFileSync(master);assert.equal(run([row]).added,0);assert.deepEqual(fs.readFileSync(master),changed);assert.equal(fs.readdirSync(backup).length,1);
 const check=`import sys,zipfile
from openpyxl import load_workbook
with zipfile.ZipFile(sys.argv[1]) as a,zipfile.ZipFile(sys.argv[2]) as b:
 changed=[n for n in a.namelist() if a.read(n)!=b.read(n)]
 assert len(changed)==2 and any(n.startswith("xl/worksheets/") for n in changed) and any(n.startswith("xl/tables/") for n in changed),changed
w=load_workbook(sys.argv[2]);s=w["Yeni Tarif Yükleme"];assert s["C5"].value=="New meal";assert s["S5"].value=="=literal\\n2. mix" and s["S5"].data_type=="s";assert s["A5"].font.bold;assert s.tables["Intake"].ref=="A3:AQ5";assert w["Tarifler"]["B4"].value=="=2+2"`;
 execFileSync(py,["-c",check,path.join(backup,fs.readdirSync(backup)[0]),master]);
 const duplicate=[...row];duplicate[1]="NK-0003";duplicate[42]="different-key";assert.throws(()=>run([duplicate]));assert.deepEqual(fs.readFileSync(master),changed);
});
test("automatic Excel sync only reads verified published records and fails independently of publication",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-excel-auto-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const master=path.join(dir,"master.xlsx");fs.writeFileSync(master,"master");
 const draft={"Orijinal Ad":"Meal","Türkçe Ad":"Yemek","Türkçe Açıklama":"Description","Tür":"Soup","Ana Ülke":"Test","Porsiyon":"2","Hazırlık Süresi":"10","Pişirme Süresi":"20","Malzemeler":"Ingredient","Tarif Adımları":"Cook"};
 const item={id:"meal",state:"published",publication:{id:"ai-production-meal",recipeId:"NK-0002"},draft};
 let calls=0;const sync=createProductionExcelSync({masterFile:master,privateDir:dir,studio:{list:()=>({batches:[{items:[item,{...item,id:"pending",state:"review"}]}]})},readApproved:()=>[{id:"ai-production-meal",productionId:"meal",importRecipeId:"NK-0002",systemKey:"ai-production-meal"}],execute:(_py,_args,opts)=>{calls++;const p=JSON.parse(opts.input);assert.equal(p.rows.length,1);assert.equal(p.rows[0][1],"NK-0002");assert.equal(p.rows[0][42],"ai-production-meal");return JSON.stringify({checked:true,added:1,existing:0});}});
 assert.equal((await sync.sync()).state,"ready");assert.equal((await sync.sync()).state,"ready");assert.equal(calls,1);
 const failed=createProductionExcelSync({masterFile:master,privateDir:dir,studio:{list:()=>({batches:[{items:[item]}]})},readApproved:()=>[],execute:()=>assert.fail("must not write")});assert.equal((await failed.sync()).state,"attention");assert.equal(item.state,"published");
});
