// Google Cloud Veo 3.1 reference-to-video. No external calls on import.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {validateMasterPrompt} from "./video-master-prompt.mjs";
const exec=promisify(execFile);
const logoHash="27129df93d23e190a76bd7ba82ae5698d2681bba2afe77be5aac0bc738b8c574";
const defaultLogo=new URL("./assets/nili-video-logo.webp",import.meta.url);
const models={standard:"veo-3.1-generate-001",fast:"veo-3.1-fast-generate-001"};
const region="us-central1";
const maxVideo=40*1024*1024;
async function adcToken(){
 const {stdout}=await exec("gcloud",["auth","application-default","print-access-token","--quiet"],{timeout:20000,maxBuffer:16384});
 return stdout.trim();
}
export function createVeo({enabled=false,paidApproved=false,project,variant="standard",sharp,logoPath=defaultLogo,fetchImpl=globalThis.fetch,getToken=adcToken,timeoutMs=60000}={}){
 const model=models[variant];if(!Object.hasOwn(models,variant))throw Error("Unknown Veo variant");
 const resource="projects/"+project+"/locations/"+region+"/publishers/google/models/"+model;
 const endpoint="https://"+region+"-aiplatform.googleapis.com/v1/"+resource;
 function logo(){
  const bytes=fs.readFileSync(logoPath);
  if(createHash("sha256").update(bytes).digest("hex")!==logoHash)throw Error("Official video logo missing or changed");
  return bytes;
 }
 function configured(){try{return enabled===true&&paidApproved===true&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project||"")&&typeof sharp==="function"&&!!logo();}catch{return false;}}
 function validate({prompt,referencePhoto}){
  if(!configured())throw Error("Veo not configured");
  validateMasterPrompt(prompt,{photoRequired:true});
  if(!Buffer.isBuffer(referencePhoto)||referencePhoto.length<4||referencePhoto.length>20*1024*1024||referencePhoto[0]!==255||referencePhoto[1]!==216||referencePhoto[2]!==255)throw Error("Invalid reference photo");
 }
 const image=(bytes,mimeType)=>({image:{bytesBase64Encoded:bytes.toString("base64"),mimeType},referenceType:"asset"});
 function validId(id){return typeof id==="string"&&id.startsWith(resource+"/operations/")&&/^[A-Za-z0-9_-]{1,128}$/.test(id.slice(resource.length+12));}
 async function request(method,body){
  if(!configured())throw Error("Veo not configured");
  const token=await getToken();
  if(typeof token!=="string"||!token||/\s/.test(token))throw Error("Veo authentication unavailable");
  const response=await fetchImpl(endpoint+":"+method,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok)throw Error("Veo HTTP "+response.status);
  // Limit the JSON response before parsing (inline base64 MP4).
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>Math.ceil(maxVideo*4/3)+65536)throw Error("Veo response too large");chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
 }
 return {configured,validate,
  async submit(input){
   validate(input);
   // Lossless WEBP -> PNG, as the Cloud endpoint only accepts JPEG/PNG.
   const png=await sharp(logo()).png().toBuffer();
   const result=await request("predictLongRunning",{instances:[{prompt:input.prompt,referenceImages:[image(png,"image/png"),image(input.referencePhoto,"image/jpeg")]}],parameters:{aspectRatio:"9:16",durationSeconds:8,sampleCount:1,resolution:"1080p",generateAudio:true,personGeneration:"allow_adult"}});
   if(!validId(result.name))throw Error("Missing Veo operation identity");
   return {id:result.name};
  },
  async status(id){
   if(!validId(id))throw Error("Invalid Veo operation identity");
   const result=await request("fetchPredictOperation",{operationName:id});
   if(result.name!==id)throw Error("Veo operation identity mismatch");
   if(result.error)return {status:"failed"};
   if(result.done!==true)return {status:"running"};
   const videos=result.response?.videos;
   if(!Array.isArray(videos)||videos.length!==1||videos[0].mimeType!=="video/mp4")return {status:"failed"};
   const encoded=videos[0].bytesBase64Encoded;
   if(typeof encoded!=="string"||encoded.length>Math.ceil(maxVideo*4/3)+4)return {status:"failed"};
   const videoBytes=Buffer.from(encoded,"base64");
   if(videoBytes.length<12||videoBytes.length>maxVideo||videoBytes.toString("base64")!==encoded||videoBytes.subarray(4,8).toString("ascii")!=="ftyp")return {status:"failed"};
   return {status:"succeeded",videoBytes};
  }
 };
}
