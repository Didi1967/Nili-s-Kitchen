// Server-side ModelArk transport. No requests are made on import.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {validateMasterPrompt} from "./video-master-prompt.mjs";
const BASE = "https://ark.ap-southeast.bytepluses.com/api/v3";
const LOGO_SHA256 = "27129df93d23e190a76bd7ba82ae5698d2681bba2afe77be5aac0bc738b8c574";
const DEFAULT_LOGO = new URL("./assets/nili-video-logo.webp",import.meta.url);
const image=(bytes,mime)=>({type:"image_url",role:"reference_image",image_url:{url:"data:"+mime+";base64,"+bytes.toString("base64")}});
export function createModelArk({apiKey,model,fetchImpl=globalThis.fetch,timeoutMs=30000,logoPath=DEFAULT_LOGO}={}) {
  function logo() {
    const bytes=fs.readFileSync(logoPath);
    if(createHash("sha256").update(bytes).digest("hex")!==LOGO_SHA256)throw Error("Official video logo missing or changed");
    return bytes;
  }
  function configured(){try{return Boolean(apiKey&&model&&logo());}catch{return false;}}
  function payload({prompt,referencePhoto}){
    if(typeof prompt!=="string"||!prompt.trim()||prompt.length>=5000)throw Error("Invalid video prompt");
    validateMasterPrompt(prompt,{photoRequired:referencePhoto!==undefined});
    const content=[{type:"text",text:prompt.trim()},image(logo(),"image/webp")];
    if(referencePhoto!==undefined){
      if(!Buffer.isBuffer(referencePhoto)||referencePhoto.length<4||referencePhoto.length>20*1024*1024||referencePhoto[0]!==255||referencePhoto[1]!==216||referencePhoto[2]!==255)throw Error("Invalid reference photo");
      content.push(image(referencePhoto,"image/jpeg"));
    }
    return {model,content,duration:8,ratio:"9:16",resolution:"720p",watermark:false,generate_audio:true};
  }
  async function request(path,body) {
    if(!configured())throw Error("ModelArk is not configured");
    const response=await fetchImpl(BASE+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(timeoutMs),...(body===undefined?{}:{body:JSON.stringify(body)})});
    if(!response.ok)throw Error("ModelArk HTTP "+response.status);
    return response.json();
  }
  return {
    configured,
    validate(input){payload(input);},
    async submit(input){
      const result=await request("/contents/generations/tasks",payload(input));
      if(typeof result.id!=="string"||!result.id)throw Error("Missing provider task ID");
      return {id:result.id};
    },
    async status(id) {
      if(typeof id!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw Error("Invalid task ID");
      const result=await request("/contents/generations/tasks/"+encodeURIComponent(id));
      const mismatch=result.status==="succeeded"&&((typeof result.duration==="number"&&result.duration!==8)||(typeof result.ratio==="string"&&result.ratio!=="9:16"));
      return {id,status:mismatch?"failed":result.status,videoUrl:mismatch?null:result.content?.video_url??null};
    }
  };
}
