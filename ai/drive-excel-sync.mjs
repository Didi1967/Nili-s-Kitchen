import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
const run=promisify(execFile);
export function createDriveExcelSync({config,folderId,fileId,execute=run,now=()=>new Date()}){
 const main="nilis-kitchen-recipes.xlsx";
 const pattern=/^nilis-kitchen-recipes_(\d{4}-\d{2}-\d{2})_(\d{4})\.xlsx$/;
 let pending;
 async function command(...args){
  if(!config||!folderId||!fileId)throw new Error("Drive configuration missing");
  const result=await execute("rclone",["--config",config,"--drive-root-folder-id",folderId,...args],{timeout:180000,maxBuffer:8*1024*1024});
  return result.stdout;
 }
 async function list(){return JSON.parse(await command("lsjson","nilidrive:","--files-only","--max-depth","1","--hash"));}
 function canonical(files){
  const matches=files.filter(f=>f.Name===main);
  if(matches.length!==1||matches[0].ID!==fileId)throw new Error("Canonical Drive file identity mismatch");
  return matches[0];
 }
 async function sync(file){
  const hash=createHash("md5").update(await readFile(file)).digest("hex");
  let files=await list();
  const current=canonical(files);
  const date= new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).format(now());
  let archive=null;
  if(current.Hashes?.MD5!==hash){
   const seq=1+Math.max(0,...files.map(f=>pattern.exec(f.Name)).filter(m=>m&&m[1]===date).map(m=>Number(m[2])));
   if(seq>9999)throw new Error("Archive sequence exhausted");
   archive="nilis-kitchen-recipes_"+date+"_"+String(seq).padStart(4,"0")+".xlsx";
   await command("copyto",file,"nilidrive:"+archive,"--immutable","--checksum");
   files=await list();
   if(!files.some(f=>f.Name===archive&&f.Hashes?.MD5===hash))throw new Error("Archive verification failed");
   canonical(files);
   await command("copyto",file,"nilidrive:"+main,"--checksum");
   files=await list();
   if(canonical(files).Hashes?.MD5!==hash)throw new Error("Canonical checksum mismatch");
  }
  const cutoff=new Date(Date.parse(date+"T00:00:00Z")-7*86400000).toISOString().slice(0,10);
  for(const f of files){
   const match=pattern.exec(f.Name);
   if(match&&match[1]<cutoff&&f.ID!==fileId)await command("deletefile","nilidrive:"+f.Name,"--drive-use-trash=true");
  }
  return {archive,unchanged:archive===null};
 }
 return {sync(file){if(pending)return pending;pending=sync(file).finally(()=>{pending=null;});return pending;}};
}
