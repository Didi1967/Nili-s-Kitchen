import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {createDriveExcelSync} from "../ai/drive-excel-sync.mjs";
const main="nilis-kitchen-recipes.xlsx", hash=createHash("md5").update("fresh").digest("hex");
const old="nilis-kitchen-recipes_2026-12-21_0001.xlsx";
const duplicate="nilis-kitchen-recipes_2026-12-20_0004.xlsx";
const date="2026-12-28T13:00:00Z";
function fixture(){
 const files=[{Name:main,ID:"main",Hashes:{md5:"e9b18e708ac810d7c0614582481732ea"}},{Name:old,ID:"old",ModTime:"2026-12-21T13:00:00Z"},{Name:duplicate,ID:"a",ModTime:"2026-12-20T00:00:00Z"},{Name:duplicate,ID:"b",ModTime:"2026-12-20T00:00:00Z"},{Name:"unrelated.xlsx",ID:"other",ModTime:"2026-01-01T00:00:00Z"}];
 const calls=[];
 const execute=async(bin,args)=>{
  assert.equal(bin,"rclone");assert.deepEqual(args.slice(0,4),["--config","config","--drive-root-folder-id","folder"]);
  const [cmd,from,to]=args.slice(4);
  calls.push([cmd,from,to,...args.slice(7)]);
  if(cmd==="lsjson")return {stdout:JSON.stringify(files)};
  if(cmd==="copyto"){
   const name=to.slice("nilidrive:".length);
   const previous=files.find(f=>f.Name===name);
   if(previous)previous.Hashes={md5:hash};
   else files.push({Name:name,ID:"new",ModTime:date,Hashes:{md5:hash}});
  }else if(cmd==="deletefile"){
   assert.ok(args.includes("--drive-use-trash=true"));
   files.splice(files.findIndex(f=>f.Name===from.slice("nilidrive:".length)),1);
  }else throw Error(cmd);
  return {stdout:""};
 };
 const sync=createDriveExcelSync({config:"config",folderId:"folder",fileId:"main",now:()=>new Date(date),execute});
 return {files,calls,sync};
}
test("archive then update original identity, trash only exact old archive, coalesce concurrent requests",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"nili-drive-"));
 try{
  const file=join(dir,"test.xlsx");await writeFile(file,"fresh");
  const {files,calls,sync}=fixture();
  const first=sync.sync(file);assert.equal(first,sync.sync(file));
  const result=await first;
  assert.equal(result.archive,"nilis-kitchen-recipes_2026-12-28_0001.xlsx");
  assert.equal(result.removed,1);
  assert.equal(files.find(f=>f.Name===main).ID,"main");
  assert.equal(files.find(f=>f.Name===main).Hashes.md5,hash);
  assert.equal(files.filter(f=>f.Name===duplicate).length,2);
  assert.ok(files.find(f=>f.ID==="other"));
  assert.deepEqual(calls.filter(c=>c[0]==="copyto").map(c=>c[2]),["nilidrive:"+result.archive,"nilidrive:"+main]);
  assert.equal((await sync.sync(file)).unchanged,true);
  assert.equal(calls.filter(c=>c[0]==="copyto").length,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("standalone retention works without export, exact seven days",async()=>{
 const {files,calls,sync}=fixture();
 assert.equal((await sync.cleanup()).removed,1);
 assert.ok(!files.find(f=>f.Name===old));
 assert.equal(calls.filter(c=>c[0]==="copyto").length,0);
});
test("canonical ID mismatch stops all mutations",async()=>{
 const {files,calls,sync}=fixture();files[0].ID="wrong";
 await assert.rejects(sync.cleanup(),/identity/);
 assert.ok(calls.every(c=>c[0]==="lsjson"));
});
test("archive verification failure never writes canonical",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"nili-drive-"));
 try{
 const file=join(dir,"test.xlsx");await writeFile(file,"fresh");
 const calls=[];
 const sync=createDriveExcelSync({config:"config",folderId:"folder",fileId:"main",execute:async(_,args)=>{
 calls.push(args);return {stdout:JSON.stringify([{Name:main,ID:"main",Hashes:{md5:"e9b18e708ac810d7c0614582481732ea"}}])};
 }});
 await assert.rejects(sync.sync(file),/Archive verification/);
 assert.equal(calls.filter(a=>a.includes("copyto")).length,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("rclone uppercase MD5 key also works",async()=>{
 const {files,sync}=fixture(); files[0].Hashes={MD5:files[0].Hashes.md5};
 assert.equal((await sync.cleanup()).removed,1);
});
