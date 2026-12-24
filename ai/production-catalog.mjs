import fs from "node:fs";
import {HEADERS} from "./professional-recipe.mjs";

export const titleKey = value => String(value??"").normalize("NFKD").toLowerCase()
 .replace(/ı/g,"i").replace(/đ/g,"d").replace(/ł/g,"l").replace(/ß/g,"ss")
 .replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]/gu,"");

const sheets = [
 ["Tarifler",["Orijinal Ad","Türkçe Ad"],["Ana Ülke"]],
 ["Yeni Tarif Yükleme",["Orijinal Ad","Türkçe Ad"],["Ana Ülke"]],
 ["Sisteme Aktarım",["Yemek Adı"],["Ülke / Bölge / Mutfak"]],
 ["Harici Tarif Arşivi",["Harici Tarif Başlığı"],["Ülke / Bölge","Mutfak"]]
];
export function workbookHistory(workbook,xlsx){
 const records=[];
 for(const [name,titles,countries] of sheets){
  const sheet=workbook.Sheets[name];if(!sheet)throw Error("Missing catalog sheet: "+name);
  const rows=xlsx.utils.sheet_to_json(sheet,{header:1,range:2,defval:"",raw:false});
  const header=rows.shift()??[];
  if(!titles.every(k=>header.includes(k))||!countries.every(k=>header.includes(k)))throw Error("Invalid catalog header: "+name);
  if(name==="Yeni Tarif Yükleme"&&(header.length!==HEADERS.length||HEADERS.some((k,i)=>header[i]!==k)))throw Error("New recipe workbook layout changed");
  let count=0;
  for(const row of rows){
   const names=titles.map(k=>String(row[header.indexOf(k)]??"").trim()).filter(Boolean);
   if(!names.length)continue;
   count++;records.push({names,country:countries.map(k=>String(row[header.indexOf(k)]??"")).filter(Boolean).join(" / ")});
  }
  if(name==="Tarifler"&&count===0)throw Error("Empty master catalog");
 }
 return records;
}
export function createCatalogGuard({masterFile,xlsx,files}){
 function records(){
  const items=workbookHistory(xlsx.readFile(masterFile,{cellDates:false}),xlsx);
  for(const file of files){
   const rows=JSON.parse(fs.readFileSync(file,"utf8"));
   if(!Array.isArray(rows))throw Error("Invalid live catalog");
   for(const r of rows){
    if(!r||typeof r!=="object")throw Error("Invalid live record");
    const names=[r.originalTitle,r.title,r.adminTitleTr,r.name,r.recipeTitle,r.titleTr,r.titleEn,r.nameTr,r.nameEn].filter(v=>typeof v==="string"&&v.trim());
    if(!names.length)throw Error("Catalog record lacks title");
    items.push({names,country:String(r.cuisine??r.country??r.area??"")});
   }
  }
  return items;
 }
 function snapshotDuplicateCheck(){
  const keys=new Set(records().flatMap(r=>r.names.map(titleKey)));
  return item=>{
   const names=[item.dish,item.draft?.["Türkçe Ad"],item.draft?.["Orijinal Ad"]].map(titleKey).filter(Boolean);
   if(!names.length)throw Error("No recipe identity");
   return names.some(k=>keys.has(k));
  };
 }
 return {
  history:()=>records().flatMap(r=>r.names.map(dish=>({dish,country:r.country}))),
  snapshotDuplicateCheck,
  checkDuplicate:item=>snapshotDuplicateCheck()(item)
 };
}
