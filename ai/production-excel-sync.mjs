import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {HEADERS,professionalRow} from "./professional-recipe.mjs";
const script=fileURLToPath(new URL("./sync-production-excel.py",import.meta.url));
export function createProductionExcelSync({masterFile,privateDir,studio,readApproved,execute=execFileSync,clock=()=>Date.now()}){
 let status={state:"waiting"},signature="",nextAttempt=0;
 const sync=()=>{
  if(clock()<nextAttempt)return status;
  try{
   const items=studio.list().batches.flatMap(b=>b.items).filter(i=>i.state==="published"&&!i.recipeCancelled&&i.publication&&i.draft);
   if(!items.length){status={state:"ready",count:0};return status;}
   const actual=new Map(readApproved().map(r=>[r.id,r]));
   const rows=items.map(i=>{
    const published=actual.get(i.publication.id);
    if(!published||String(published.importRecipeId)!==String(i.publication.recipeId)||published.productionId!==i.id)throw Error("Publication identity mismatch");
    const photo="/recipe-import-images/ai-production-"+i.id+".jpg";
    const row=professionalRow({...i.draft,"Geçici ID":i.id,"Fotoğraf":photo,"E-Kitap Görsel URL":photo,"Editör Kararı":"Onaylandı","Editoryal Durum":"Onaylandı"});
    row[HEADERS.indexOf("Recipe ID")]=String(published.importRecipeId);
    row[HEADERS.indexOf("System Key")]=String(published.systemKey||published.id);
    row[HEADERS.indexOf("Yayına Açık")]=published.publishEnabled===false?"Hayır":"Evet";
    return row;
   });
   const st=fs.statSync(masterFile),key=JSON.stringify([st.mtimeMs,st.size,rows.map(r=>r[1])]);
   if(key===signature)return status;
   const result=JSON.parse(execute(process.env.NILI_EXCEL_PYTHON||"python3",[script,masterFile,path.join(privateDir,"excel-master-backups")],{input:JSON.stringify({headers:HEADERS,rows}),encoding:"utf8",timeout:25000,maxBuffer:65536,windowsHide:true,stdio:["pipe","pipe","pipe"]}));
   if(!result.checked||result.added+result.existing!==rows.length)throw Error("Excel sync verification");
   const after=fs.statSync(masterFile);signature=JSON.stringify([after.mtimeMs,after.size,rows.map(r=>r[1])]);
   status={state:"ready",count:rows.length,updatedAt:new Date(clock()).toISOString()};
  }catch{status={state:"attention",code:"EXCEL_SYNC_BLOCKED"};nextAttempt=clock()+5*60*1000;}
  return status;
 };
 return {sync,status:()=>({...status})};
}
