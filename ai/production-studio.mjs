import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";

export function createProductionStudio({file,queue,recipeClient,selectDishes,makePrompt,checkDuplicate,publish,clock=()=>new Date()}){
 let data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{batches:[]};
 let busy=false;
 for(const i of data.batches.flatMap(b=>b.items)){if(["preparing","publishing"].includes(i.state)){i.state="attention";save();}}
 function save(){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+"."+randomUUID();fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:"wx"});fs.renameSync(tmp,file);}
 const key=s=>s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
 const day=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty",year:"numeric",month:"2-digit",day:"2-digit"}).format(clock());
 const find=id=>{const item=data.batches.flatMap(b=>b.items).find(i=>i.id===id);if(!item)throw Error("Unknown item");return item;};
 async function locked(fn){if(busy)throw Error("Studio busy");busy=true;try{return await fn();}finally{busy=false;}}
 async function duplicate(i){if(typeof checkDuplicate!=="function")throw Error("Catalog unavailable");const result=await checkDuplicate(i);if(result!==false)throw Error("Duplicate or unverified catalog");}
 return {
 list:()=>structuredClone(data),
 propose:()=>locked(async()=>{
 const date=day();if(data.batches.some(b=>b.date===date))return structuredClone(data.batches.find(b=>b.date===date));
 const candidates=await selectDishes();if(!Array.isArray(candidates)||candidates.length!==9)throw Error("Expected nine dishes");
 const countries=new Set(),names=new Set(),items=[];
 for(const c of candidates){if(typeof c.dish!=="string"||typeof c.country!=="string"||!c.dish.trim()||!c.country.trim()||c.dish.length>200||c.country.length>200)throw Error("Invalid dish");
 const n=key(c.dish),k=key(c.country);if(names.has(n)||countries.has(k)||data.batches.some(b=>b.items.some(i=>key(i.dish)===n)))throw Error("Repeated dish or country");
 await duplicate(c);names.add(n);countries.add(k);items.push({id:randomUUID(),dish:c.dish,country:c.country,state:"proposed"});}
 const batch={date,items};data.batches.push(batch);save();return structuredClone(batch);
 }),
 approveDish:id=>locked(async()=>{const i=find(id);if(i.state!=="proposed")throw Error("Not proposed");const b=data.batches.find(b=>b.items.includes(i));if(b.items.filter(x=>x.approvedAt||!["proposed","rejected"].includes(x.state)).length>=7)throw Error("Seven video limit");await duplicate(i);i.approvedAt=clock().toISOString();i.state="approved";save();return structuredClone(i);}),
 reject:id=>locked(async()=>{const i=find(id);if(!["proposed","review"].includes(i.state))throw Error("Cannot reject");i.state="rejected";save();}),
 tick:()=>locked(async()=>{for(const i of data.batches.flatMap(b=>b.items)){
 if(i.state==="approved"){i.state="preparing";save();try{await duplicate(i);i.draft=await recipeClient.generate({dish:i.dish,country:i.country,language:"en"});const prompt=await makePrompt(i);i.jobId=queue.enqueue(prompt).id;i.state="video";save();}catch{i.state="attention";save();}}
 if(i.state==="video"){let j=queue.list().find(j=>j.id===i.jobId);if(!j){i.state="attention";save();continue;}try{if(j.state==="queued"){const today=day();if(data.batches.flatMap(b=>b.items).filter(x=>x.submissionDay===today).length>=7)continue;i.submissionDay=today;save();j=await queue.submit(j.id);}else if(["submitted","running"].includes(j.state))j=await queue.refresh(j.id);}catch{continue;}if(j.state==="succeeded"&&j.videoUrl){i.videoUrl=j.videoUrl;i.state="review";save();}else if(["failed","uncertain","cancelled"].includes(j.state)){i.state="attention";save();}}
 }}),
 approveVideo:id=>locked(async()=>{const i=find(id);if(i.state!=="review")throw Error("Video not ready");await duplicate(i);i.state="publishing";save();try{if(typeof publish!=="function")throw Error("Publisher unavailable");await publish(structuredClone(i));i.state="published";save();}catch{i.state="attention";save();throw Error("Publication needs reconciliation");}return structuredClone(i);})
 };
}
