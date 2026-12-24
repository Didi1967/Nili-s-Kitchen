// Classic Nili's Kitchen video contract; no paid submission for stale or incomplete prompts.
// Content quality and visual brand fidelity still require explicit human review.
const sections=["CHEF — MANDATORY","FORMAT","SETTING","INGREDIENTS","TIMELINE","CONTINUITY","PHYSICAL REALISM","AUTHENTICITY","BRANDING","NEGATIVE PROMPT","AUDIO","FINAL FRAME"];
export function validateMasterPrompt(prompt,{photoRequired=false}={}){
 if(typeof prompt!=="string"||prompt.length<4500||prompt.length>=5000||prompt.trim()!==prompt)throw Error("Invalid video prompt length");
 const missing=sections.filter(section=>!prompt.includes(section+":"));
 const must=[/\bImage 1\b/i,/\b30[-–— ]35\b/,/\bfemale chef\b/i,/\b8[- ]second\b/i,/9:16/,/left chest/i,/right chest/i,/right upper sleeve/i,/head completely uncovered/i,/(tied back|secured back)/i,/short[^.\n]{0,60}(nails|fingernails)/i,/(unpolished|no nail polish|polish-free)/i,/(natural makeup|no makeup|makeup-free)/i,/no headscarf/i,/6\.0[–—-]8\.0s/i,/final frame/i];
 if(photoRequired)must.push(/\bImage 2\b/i);
 if(missing.length||must.some(pattern=>!pattern.test(prompt)))throw Error("Master video prompt required");
 return prompt;
}
