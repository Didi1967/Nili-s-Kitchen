import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";

// Single-process persistent queue. Submission is explicit; ambiguous failures are never retried automatically.
export function createVideoQueue({file,provider,veoProvider,veoFastProvider,archiveVeo,omniProvider,runwayProvider,referenceFrame,referencePhoto,limit=100}){
  let jobs=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):[];
  if(!Array.isArray(jobs))throw new Error("Invalid video queue");
  function save(next){
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    const tmp=file+"."+randomUUID()+".tmp";
    try{fs.writeFileSync(tmp,JSON.stringify(next,null,2),{mode:0o600,flag:"wx"});fs.renameSync(tmp,file);}
    finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
    jobs=next;
  }
  function update(id,patch){
    const next=jobs.map(j=>j.id===id?{...j,...patch,updatedAt:new Date().toISOString()}:j);
    save(next);return structuredClone(next.find(j=>j.id===id));
  }
  if(jobs.some(j=>j.state==="submitting"))save(jobs.map(j=>j.state==="submitting"?{...j,state:"uncertain"}:j));
  const get=id=>{const j=jobs.find(j=>j.id===id);if(!j)throw new Error("Unknown job");return j;};
  const polling=new Set();
  const providerFor=j=>j.provider===undefined||j.provider==="seedance"?provider:j.provider==="veo"?veoProvider:j.provider==="veo-fast"?veoFastProvider:j.provider==="omni"?omniProvider:j.provider==="runway"?runwayProvider:null;
  return {
    list:()=>structuredClone(jobs),
    enqueue(prompt,{referenceId,provider:kind}={}){
      if(typeof prompt!=="string"||!prompt.trim()||prompt.length>=5000)throw new Error("Invalid prompt");
      if(jobs.filter(j=>["queued","submitting","submitted","running"].includes(j.state)).length>=limit)throw new Error("Queue capacity reached");
      if(referenceId!==undefined&&(!/^[0-9a-f-]{36}$/.test(referenceId)||typeof referencePhoto!=="function"))throw Error("Invalid reference identity");
      if(kind!==undefined&&kind!=="seedance"&&kind!=="veo"&&kind!=="veo-fast"&&kind!=="omni"&&kind!=="runway")throw Error("Unknown video provider");
      if(["veo","veo-fast","omni","runway"].includes(kind)&&(!providerFor({provider:kind})?.configured()||!referenceId||typeof archiveVeo!=="function"))throw Error("Veo not configured");
      if(kind==="runway"&&typeof referenceFrame!=="function")throw Error("Runway frame required");
      const j={...(kind?{provider:kind}:{}),id:randomUUID(),prompt:prompt.trim(),...(referenceId?{referenceId}:{}),state:"queued",createdAt:new Date().toISOString()};
      save([...jobs,j]);return structuredClone(j);
    },
    async submit(id){
      const j=get(id);
      if(j.state!=="queued")throw new Error("Job is not queued");
      const provider=providerFor(j);
      if(!provider?.configured())throw new Error("Provider not configured");
      let input;
      try{
        input={prompt:j.prompt,...(j.referenceId?{referencePhoto:(j.provider==="runway"?referenceFrame:referencePhoto)(j.referenceId)}:{})};
        provider.validate?.(input);
      }catch{return update(id,{state:"failed",problem:"VIDEO_PREFLIGHT_FAILED"});}
      update(id,{state:"submitting"});
      try{const result=await provider.submit(input);return update(id,{state:"submitted",providerId:result.id});}
      catch{ return update(id,{state:"uncertain"}); }
    },
    async refresh(id){
      const j=get(id);
      if(!["submitted","running"].includes(j.state)||polling.has(id))throw new Error("Job cannot be refreshed");
      polling.add(id);
      try{
        const provider=providerFor(j);
        if(!(provider?.pollConfigured?.()??provider?.configured()))throw Error("Provider not configured");
        const result=await provider.status(j.providerId);
        const state=({queued:"submitted",running:"running",succeeded:"succeeded",failed:"failed",expired:"failed",cancelled:"cancelled"})[result.status];
        if(!state)throw new Error("Unknown provider status");
        if(["veo","veo-fast","omni","runway"].includes(j.provider)&&state==="succeeded"){
          try{if(result.archiveUnavailable)throw Error("Archive unavailable");await archiveVeo(j.referenceId,result.videoBytes);}
          catch{return ["omni","runway"].includes(j.provider)?update(id,{state:"succeeded",archived:false,problem:"PARTNER_ARCHIVE_FAILED"}):update(id,{state:"failed",problem:"VEO_ARCHIVE_FAILED"});}
          return update(id,{state,archived:true});
        }
        return update(id,{state,videoUrl:state==="succeeded"?result.videoUrl:null});
      }finally{polling.delete(id);}
    },
    cancel(id){if(get(id).state!=="queued")throw new Error("Only queued jobs can be cancelled");return update(id,{state:"cancelled"});}
  };
}

