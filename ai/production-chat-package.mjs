import {HEADERS,professionalRow} from "./professional-recipe.mjs";
import {partnerPrompt,PARTNER_KINDS} from "./runway-client.mjs";
import {validateMasterPrompt} from "./video-master-prompt.mjs";

const reserved=new Set(["Geçici ID","Recipe ID","System Key","Yayına Açık","Fotoğraf","E-Kitap Görsel URL","Kaynak URL","Doğrulama Kaynağı","Doğrulama Durumu","Editoryal Durum","Editör Kararı","Editör Notu"]);
export const MAX_CHAT_ITEMS=30;
export const CHAT_FIELDS=HEADERS.filter(k=>!reserved.has(k));
const valid=(v,max=8000)=>typeof v==="string"&&Boolean(v.trim())&&v.length<=max;
export function validateRecipeDraft(item,raw){
 const i={...item,draft:raw};
  if(!i.draft||!CHAT_FIELDS.every(k=>valid(i.draft[k]))||!["Kolay","Orta","Zor"].includes(i.draft["Zorluk"]))throw Error("Invalid ChatGPT package recipe");
  if(!valid(i.draft.socialTitle)||!valid(i.draft.socialDescription)||!Array.isArray(i.draft.hashtags)||i.draft.hashtags.length!==5||!i.draft.hashtags.every(t=>typeof t==="string"&&/^#[a-zA-Z0-9_]+$/.test(t))||new Set(i.draft.hashtags.map(t=>t.toLowerCase())).size!==5)throw Error("Invalid ChatGPT package social copy");
  const draft=Object.fromEntries(CHAT_FIELDS.map(k=>[k,i.draft[k].trim()]));
  Object.assign(draft,{"Orijinal Ad":i.dish.trim(),"Ana Ülke":i.country.trim(),"Doğrulama Durumu":"Doğrulama gerekli","Editoryal Durum":"Taslak","Editör Kararı":"Bekliyor",socialTitle:i.draft.socialTitle.trim(),socialDescription:i.draft.socialDescription.trim(),hashtags:i.draft.hashtags});
  professionalRow(draft);
 return draft;
}
export function validateChatPackage(input){
 if(!input||input.version!==1||!Array.isArray(input.items)||input.items.length<1||input.items.length>MAX_CHAT_ITEMS)throw Error("Invalid ChatGPT package");
 if(input.kitchenStandard!==undefined&&![1,2,3].includes(input.kitchenStandard))throw Error("Invalid ChatGPT package prompt");
 const names=new Set(),files=new Set();
 return input.items.map((i)=>{
  if(!i||!valid(i.dish,200)||!valid(i.country,200)||!/^([A-Z]{2})$/.test(i.countryCode))throw Error("Invalid ChatGPT package country");
  const key=i.dish.trim().toLowerCase();
  if(names.has(key))throw Error("Duplicate ChatGPT package title");names.add(key);
  if(typeof i.photoFile!=="string"||!/^[-a-zA-Z0-9_]+\.(jpg|jpeg|png|webp)$/i.test(i.photoFile)||files.has(i.photoFile.toLowerCase()))throw Error("Invalid ChatGPT package photo");
  files.add(i.photoFile.toLowerCase());
  if(!i.preview||!["description","ingredients","regionalNote"].every(k=>valid(i.preview[k],1000)))throw Error("Invalid ChatGPT package preview");
  if(typeof i.videoPrompt!=="string"||i.videoPrompt.trim().length<4500||i.videoPrompt.length>=5000)throw Error("Invalid ChatGPT package prompt");
  if([1,2,3].includes(input.kitchenStandard)){try{validateMasterPrompt(i.videoPrompt.trim(),{photoRequired:true,kitchenRequired:true,logoRequired:input.kitchenStandard===2,shootingV3:input.kitchenStandard===3});}catch{throw Error("Invalid ChatGPT package prompt");}}
  const extra={};
  if(i.runwayFrameFile!==undefined){
   if(typeof i.runwayFrameFile!=="string"||!/^[-a-zA-Z0-9_]+\.(jpg|jpeg|png|webp)$/i.test(i.runwayFrameFile)||files.has(i.runwayFrameFile.toLowerCase()))throw Error("Invalid ChatGPT package photo");
   files.add(i.runwayFrameFile.toLowerCase());extra.runwayFrameFile=i.runwayFrameFile;
  }
  if(i.providerActions!==undefined){
   if(!i.providerActions||typeof i.providerActions!=="object"||Array.isArray(i.providerActions)||Object.keys(i.providerActions).some(k=>!PARTNER_KINDS.includes(k)))throw Error("Invalid ChatGPT package prompt");
   extra.providerActions={};
   for(const [kind,action] of Object.entries(i.providerActions)){
    try{partnerPrompt(i,kind,action);}catch{throw Error("Invalid ChatGPT package prompt");}
    extra.providerActions[kind]=action.trim();
   }
  }
  const draft=validateRecipeDraft(i,i.draft);
  return {...extra,...(input.kitchenStandard===3?{kitchenStandard:3}:{}),dish:i.dish.trim(),country:i.country.trim(),countryCode:i.countryCode,photoFile:i.photoFile,preview:Object.fromEntries(["description","ingredients","regionalNote"].map(k=>[k,i.preview[k].trim()])),draft,videoPrompt:i.videoPrompt.trim()};
 });
}
