import test from "node:test";
import assert from "node:assert/strict";
import {KITCHEN_SETTING,KITCHEN_NEGATIVE,LOGO_BRANDING,LOGO_NEGATIVE,KITCHEN_SETTING_V3,LOGO_BRANDING_V3,CAMERA_V3,TIMELINE_V3,CONTINUITY_V3,NEGATIVE_V3,validateMasterPrompt,validateKitchenSetting,validateLogoPlacement} from "./video-master-prompt.mjs";
import {validateChatPackage,CHAT_FIELDS} from "./production-chat-package.mjs";
const base="CHEF — MANDATORY:\n30–35 female chef. Image 1 logo left chest, name right chest, flag right upper sleeve. Head completely uncovered, hair tied back, short nails, no nail polish, natural makeup, no headscarf.\nFORMAT:\n8-second 9:16\nSETTING:\n";
const tail="\nINGREDIENTS:\nFood.\nTIMELINE:\n6.0–8.0s finished dish.\nCONTINUITY:\nSame ingredients.\nPHYSICAL REALISM:\nRealistic.\nAUTHENTICITY:\nRegional.\nBRANDING:\nLogo once.\nNEGATIVE PROMPT:\n";
const last="\nAUDIO:\nNatural.\nFINAL FRAME:\nImage 2 finished dish. ";
const prompt=(setting,negative)=>(base+setting+tail+negative+last).padEnd(4700,"x");
test("new kitchen contract requires exact positive and negative blocks in their own sections; legacy remains compatible",()=>{
 const good=prompt(KITCHEN_SETTING,KITCHEN_NEGATIVE),old=prompt("Painted wall","No other text");
 assert.equal(validateMasterPrompt(good,{photoRequired:true,kitchenRequired:true}),good);
 assert.equal(validateMasterPrompt(old,{photoRequired:true}),old);
 assert.throws(()=>validateMasterPrompt(old,{photoRequired:true,kitchenRequired:true}),/Full kitchen setting required/);
 assert.throws(()=>validateKitchenSetting(prompt(KITCHEN_NEGATIVE,KITCHEN_SETTING)),/Full kitchen setting required/);
});
test("marked new Chat packages reject blank walls, legacy packages still import",()=>{
 const make=videoPrompt=>({version:1,items:[{dish:"Cartola",country:"Brazil",countryCode:"BR",photoFile:"cartola.jpg",preview:{description:"Dish",ingredients:"Banana",regionalNote:"Regional"},draft:{...Object.fromEntries(CHAT_FIELDS.map(k=>[k,"Content"])),Zorluk:"Orta",socialTitle:"Title",socialDescription:"Description",hashtags:["#a","#b","#c","#d","#e"]},videoPrompt}]});
 const old=make(prompt("Bare wall","No extra people"));assert.equal(validateChatPackage(old).length,1);
 assert.throws(()=>validateChatPackage({...old,kitchenStandard:1}),/Invalid ChatGPT package prompt/);
 assert.equal(validateChatPackage({...make(prompt(KITCHEN_SETTING,KITCHEN_NEGATIVE)),kitchenStandard:1}).length,1);
});

test("version 2 logo contract requires exclusive left-chest-only placement and no final frame logo",()=>{
 const good=prompt(KITCHEN_SETTING,KITCHEN_NEGATIVE+" "+LOGO_NEGATIVE).replace("Logo once.",LOGO_BRANDING);
 const fixed=good.slice(0,4700);
 assert.equal(validateMasterPrompt(fixed,{photoRequired:true,kitchenRequired:true,logoRequired:true}),fixed);
 assert.throws(()=>validateLogoPlacement(prompt(KITCHEN_SETTING,KITCHEN_NEGATIVE)),/Exclusive chef chest logo required/);
 const p={version:1,kitchenStandard:2,items:[{dish:"Cartola",country:"Brazil",countryCode:"BR",photoFile:"cartola.jpg",preview:{description:"Dish",ingredients:"Banana",regionalNote:"Regional"},draft:{...Object.fromEntries(CHAT_FIELDS.map(k=>[k,"Content"])),Zorluk:"Orta",socialTitle:"Title",socialDescription:"Description",hashtags:["#a","#b","#c","#d","#e"]},videoPrompt:fixed}]};
 assert.equal(validateChatPackage(p).length,1);p.items[0].videoPrompt=prompt(KITCHEN_SETTING,KITCHEN_NEGATIVE);
 assert.throws(()=>validateChatPackage(p),/Invalid ChatGPT package prompt/);
});

test("V3 validates lighting, full-frontal camera, first-frame action, physical ingredient additions and final one second",()=>{
 const good=prompt(KITCHEN_SETTING_V3,KITCHEN_NEGATIVE+" "+LOGO_NEGATIVE+" "+NEGATIVE_V3)
 .replace("8-second 9:16","8-second 9:16 "+CAMERA_V3)
 .replace("6.0–8.0s finished dish.",TIMELINE_V3)
 .replace("Same ingredients.",CONTINUITY_V3)
 .replace("Logo once.",LOGO_BRANDING_V3).slice(0,4800);
 assert.equal(validateMasterPrompt(good,{photoRequired:true,shootingV3:true}),good);
 for(const phrase of [CAMERA_V3,TIMELINE_V3,CONTINUITY_V3,KITCHEN_SETTING_V3,LOGO_BRANDING_V3,NEGATIVE_V3])assert.throws(()=>validateMasterPrompt(good.replace(phrase," ".repeat(phrase.length)),{photoRequired:true,shootingV3:true}));
 assert.throws(()=>validateMasterPrompt(good.replace("Food.","6.0–8.0s"),{photoRequired:true,shootingV3:true}));
 const p={version:1,kitchenStandard:3,items:[{dish:"Cartola",country:"Brazil",countryCode:"BR",photoFile:"cartola.jpg",preview:{description:"Dish",ingredients:"Banana",regionalNote:"Regional"},draft:{...Object.fromEntries(CHAT_FIELDS.map(k=>[k,"Content"])),Zorluk:"Orta",socialTitle:"Title",socialDescription:"Description",hashtags:["#a","#b","#c","#d","#e"]},videoPrompt:good}]};
 assert.equal(validateChatPackage(p)[0].kitchenStandard,3);
 p.items[0].videoPrompt=prompt(KITCHEN_SETTING,KITCHEN_NEGATIVE);assert.throws(()=>validateChatPackage(p));
});
