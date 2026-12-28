import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
const run=promisify(execFile);
const MAIN="nilis-kitchen-recipes.xlsx";
const ARCHIVE=/^nilis-kitchen-recipes_(\d{4}-\d{2}-\d{2})_(\d{4})\.xlsx$/;
function md5(file){
 const hash=String(file?.Hashes?.md5 ?? file?.Hashes?.MD5 ?? "").toLowerCase();
 return /^[a-f0-9]{32}$/.test(hash)?hash:null;
}
function localDate(date){
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date).map(p=>[p.type,p.value]));
 return parts.year+"-"+parts.month+"-"+parts.day;
}
export function createDriveExcelSync({config,folderId,fileId,execute=run,now=()=>new Date()}){
 let pending;
 async function command(...args){
  if(!config||!folderId||!fileId)throw new Error("Drive configuration missing");
  const result=await execute("rclone",["--config",config,"--drive-root-folder-id",folderId,...args],{timeout:180000,maxBuffer:8*1024*1024});
  return result.stdout;
 }
 async function list(){return JSON.parse(await command("lsjson","nilidrive:","--files-only","--max-depth","1","--hash"));}
 function canonical(files){
  const matches=files.filter(f=>f.Name===MAIN);
  if(matches.length!==1||matches[0].ID!==fileId||!md5(matches[0]))throw new Error("Canonical Drive file identity or hash mismatch");
  return matches[0];
 }
 async function cleanup(files){
  canonical(files);
  const cutoff=now().getTime()-7*86400000;
  let removed=0;
  for(const f of files){
   const match=ARCHIVE.exec(f.Name);
   if(!match||!f.ID||f.ID===fileId||!Number.isFinite(Date.parse(f.ModTime))||Date.parse(f.ModTime)>cutoff||match[1]>localDate(new Date(cutoff)))continue;
   const fresh=await list();
   canonical(fresh);
   const exact=fresh.filter(x=>x.Name===f.Name);
   if(exact.length!==1||exact[0].ID!==f.ID||exact[0].ModTime!==f.ModTime)continue;
   await command("deletefile","nilidrive:"+f.Name,"--drive-use-trash=true");
   removed++;
  }
  return removed;
 }
 async function sync(file){
  const hash=createHash("md5").update(await readFile(file)).digest("hex");
  let files=await list();
  const current=canonical(files);
  const date=localDate(now());
  let archive=null;
  if(md5(current)!==hash){
   const seq=1+Math.max(0,...files.map(f=>ARCHIVE.exec(f.Name)).filter(m=>m&&m[1]===date).map(m=>Number(m[2])));
   if(seq>9999)throw new Error("Archive sequence exhausted");
   archive="nilis-kitchen-recipes_"+date+"_"+String(seq).padStart(4,"0")+".xlsx";
   await command("copyto",file,"nilidrive:"+archive,"--immutable","--checksum");
   files=await list();
   const matches=files.filter(f=>f.Name===archive);
   if(matches.length!==1||md5(matches[0])!==hash||matches[0].ID===fileId)throw new Error("Archive verification failed");
   if(md5(canonical(files))!==md5(current))throw new Error("Canonical Drive file changed during export");
   await command("copyto",file,"nilidrive:"+MAIN,"--checksum");
   files=await list();
   if(md5(canonical(files))!==hash)throw new Error("Canonical checksum mismatch");
  }
  return {archive,unchanged:archive===null,removed:await cleanup(files)};
 }
 function exclusive(work){
  if(pending)return pending;
  pending=work().finally(()=>{pending=null;});
  return pending;
 }
 return {sync(file){return exclusive(()=>sync(file));},cleanup(){return exclusive(async()=>({unchanged:true,removed:await cleanup(await list())}));}};
}
