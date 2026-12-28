// Classic Nili's Kitchen video contract; no paid submission for stale or incomplete prompts.
// Content quality and visual brand fidelity still require explicit human review.
const sections=["CHEF — MANDATORY","FORMAT","SETTING","INGREDIENTS","TIMELINE","CONTINUITY","PHYSICAL REALISM","AUTHENTICITY","BRANDING","NEGATIVE PROMPT","AUDIO","FINAL FRAME"];
// Version 1 setting contract, required for newly marked Chat packages and newly generated editor prompts.
export const KITCHEN_SETTING="A premium contemporary, fully equipped working kitchen with rich visual depth behind the chef: sleek cabinetry, illuminated open shelves with modern ceramic bowls and glasses, stainless-steel pans, neat utensils, unlabelled spice jars, modern cutting boards, integrated ovens, induction hob and stylish extractor hood. Visually abundant but organized, spotless, realistic and functional. Soft natural side light and subtle warm under-cabinet LEDs. Keep this modern kitchen clearly visible and unchanged from 0.0–6.0s.";
export const KITCHEN_NEGATIVE="No bare painted wall, empty minimalist backdrop, blank studio, rustic farmhouse, vintage or traditional kitchen decor, antique copper displays, missing appliances, changing background, readable labels or excess people.";
export const LOGO_BRANDING="Use Image 1 only as the original logo reference. The Nili’s Kitchen logo appears exactly once in the entire scene, stitched only on the chef's white jacket on the left chest. Chef's name on right chest and country flag on right upper sleeve only. When the chef is out of frame, the logo is absent. No logo in the final dish-only 6.0–8.0s shot.";
export const LOGO_NEGATIVE="No logo on walls, cabinets, countertops, utensils, appliances, plates, food, apron, background, captions, overlays, watermarks or closing frame. No second logo or extra branding.";
function sectionBody(prompt,name){
 const start=prompt.indexOf(name+":");
 if(start<0)return "";
 const end=sections.map(s=>prompt.indexOf(s+":",start+name.length+1)).filter(n=>n>=0).sort((a,b)=>a-b)[0]??prompt.length;
 return prompt.slice(start+name.length+1,end);
}
export function validateKitchenSetting(prompt){
 if(typeof prompt!=="string"||!sectionBody(prompt,"SETTING").includes(KITCHEN_SETTING)||!sectionBody(prompt,"NEGATIVE PROMPT").includes(KITCHEN_NEGATIVE))throw Error("Full kitchen setting required");
 return prompt;
}
export function validateLogoPlacement(prompt){
 if(typeof prompt!=="string"||!sectionBody(prompt,"BRANDING").includes(LOGO_BRANDING)||!sectionBody(prompt,"NEGATIVE PROMPT").includes(LOGO_NEGATIVE))throw Error("Exclusive chef chest logo required");
 return prompt;
}
export function validateMasterPrompt(prompt,{photoRequired=false,kitchenRequired=false,logoRequired=false}={}){
 if(typeof prompt!=="string"||prompt.length<4500||prompt.length>=5000||prompt.trim()!==prompt)throw Error("Invalid video prompt length");
 const missing=sections.filter(section=>!prompt.includes(section+":"));
 const must=[/\bImage 1\b/i,/\b30[-–— ]35\b/,/\bfemale chef\b/i,/\b8[- ]second\b/i,/9:16/,/left chest/i,/right chest/i,/right upper sleeve/i,/head completely uncovered/i,/(tied back|secured back)/i,/short[^.\n]{0,60}(nails|fingernails)/i,/(unpolished|no nail polish|polish-free)/i,/(natural makeup|no makeup|makeup-free)/i,/no headscarf/i,/6\.0[–—-]8\.0s/i,/final frame/i];
 if(photoRequired)must.push(/\bImage 2\b/i);
 if(missing.length||must.some(pattern=>!pattern.test(prompt)))throw Error("Master video prompt required");
 if(kitchenRequired)validateKitchenSetting(prompt);
 if(logoRequired)validateLogoPlacement(prompt);
 return prompt;
}
