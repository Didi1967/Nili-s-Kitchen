import fs from "node:fs";
import {downloadRunwayVideo} from "./public-recipe-video.mjs";

export const PARTNER_KINDS=["omni","runway"];
const MODEL={omni:"gemini_omni_flash_1.2",runway:"gen4_turbo"};
const LIMIT={omni:4000,runway:1000};
const BASE="https://api.dev.runwayml.com/v1";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function partnerPromptText(item,kind,action){
 const omni=kind==="omni";
 const prompt=(omni?"Use first reference image (Image 1) only for the exact original logo; second (Image 2) is the exact finished dish. 8s. ":"Animate the supplied chef opening frame; preserve her outfit and identity. 8s. ")+
 "9:16 photorealistic "+item.dish+" ("+item.country+"). 35-year-old female chef, uncovered head, long tied-back hair, natural makeup, short unpolished nails, white jacket. Original logo only once on left chest, name right chest, flag right upper sleeve. No other branding or headwear. Bright modern light-toned equipped kitchen, shelves, appliances, daylight. Straight-on eye-level frontal camera, face and hands visible, no side/diagonal. Move from first frame. "+
 "Authentic preparation: "+action.trim()+". Show each ingredient physically added before appearing; no teleporting, vanishing or impossible changes. Real hands and heat. "+
 "7.0–8.0s"+" exclusively stunning plated finished dish, static food photography; no chef, logo, text or overlays. "+(omni?"Natural cooking sounds only, no music.":"");
 return prompt;
}
export function partnerActionLimit(item,kind){
 if(!PARTNER_KINDS.includes(kind))throw Error("Unknown video provider");
 return Math.max(0,LIMIT[kind]-partnerPromptText(item,kind,"").length);
}
export function partnerPrompt(item,kind,action){
 if(!PARTNER_KINDS.includes(kind)||typeof action!=="string"||!action.trim())throw Error("Provider prompt required");
 const prompt=partnerPromptText(item,kind,action);
 if(prompt.length>LIMIT[kind])throw Error("Provider prompt too long");
 return prompt;
}
export function createRunway({kind,enabled=false,paidApproved=false,apiKey,sharp,fetchImpl=fetch,download=downloadRunwayVideo,logo=()=>fs.readFileSync(new URL("./assets/nili-video-logo.webp",import.meta.url))}){
 if(!PARTNER_KINDS.includes(kind))throw Error("Unknown video provider");
 const configured=()=>Boolean(enabled&&paidApproved&&typeof apiKey==="string"&&apiKey.trim());
 const pollConfigured=()=>Boolean(typeof apiKey==="string"&&apiKey.trim());
 const validate=({prompt,referencePhoto})=>{
  if(typeof prompt!=="string"||!prompt.trim()||prompt.length>LIMIT[kind]||!Buffer.isBuffer(referencePhoto)||!referencePhoto.length||referencePhoto.length>5*1024*1024)throw Error("Provider input invalid");
 };
 async function request(endpoint,body){
  const res=await fetchImpl(BASE+endpoint,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+apiKey,"X-Runway-Version":"2024-11-06",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(35000)});
  if(!res.ok)throw Error("Runway API request failed");
  return res.json();
 }
 const uri=(bytes,mime)=>"data:"+mime+";base64,"+bytes.toString("base64");
 return {configured,pollConfigured,validate,
 async submit(input){
  if(!configured())throw Error("Partner not configured");validate(input);
  // Previously approved Runway prompts may be retried after the duration update.
  const promptText=kind==="runway"?input.prompt.replace("identity. 10s. ","identity. 8s. ").replace("8.0–10.0s exclusively stunning","6.0–8.0s exclusively stunning"):input.prompt;
  const body={model:MODEL[kind],promptText,ratio:"720:1280",duration:8};
  if(kind==="omni"){
   const png=await sharp(logo()).png().toBuffer();
   if(!png.length||png.length>5*1024*1024)throw Error("Invalid logo");
   body.references=[{uri:uri(png,"image/png")},{uri:uri(input.referencePhoto,"image/jpeg")}];
  } else body.promptImage=uri(input.referencePhoto,"image/jpeg");
  const result=await request(kind==="omni"?"/text_to_video":"/image_to_video",body);
  if(!UUID.test(result?.id))throw Error("Invalid task identity");
  return {id:result.id};
 },
 async status(id){
  if(!pollConfigured()||!UUID.test(id))throw Error("Invalid task identity");
  const r=await request("/tasks/"+id);
  const status=({PENDING:"queued",THROTTLED:"queued",RUNNING:"running",SUCCEEDED:"succeeded",FAILED:"failed",CANCELED:"cancelled"})[r.status];
  if(!status)throw Error("Unknown Runway status");
  if(status!=="succeeded")return {status};
  if(!Array.isArray(r.output)||r.output.length!==1||typeof r.output[0]!=="string")return {status,archiveUnavailable:true};
  try{return {status,videoBytes:await download(r.output[0])};}catch{return {status,archiveUnavailable:true};}
 }};
}
