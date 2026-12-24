#!/usr/bin/env node
// Stage the exact production script only; never edit the source or overwrite a candidate.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const [source,out,...extra]=process.argv.slice(2);
if(!source||!out||extra.length||fs.existsSync(out))throw Error("Usage: prepare-chat-bridge-admin.mjs CURRENT_ADMIN NEW_ADMIN (new file)");
const marker='<script>\n(()=>{\nconst el=id=>document.getElementById(id);\nconst root=el("productionBatches")';
function block(html){
 const start=html.indexOf(marker),end=html.indexOf("</script>",start);
 if(start<0||end<0||start!==html.lastIndexOf(marker))throw Error("Production script not uniquely identified");
 return html.slice(start,end+9);
}
const original=fs.readFileSync(source,"utf8");
const old=block(original);
if(createHash("sha256").update(old).digest("hex")!=="c0e2e48eb60a6c3ed882154cae680d7b2cdb29d5e16078a63f292bee6c30dc0e")throw Error("Admin production script changed; review before deployment");
const target=fs.readFileSync(fileURLToPath(new URL("../admin.html",import.meta.url)),"utf8");
const replacement=block(target);
const candidate=original.replace(old,()=>replacement);
for(const [,script] of candidate.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)){
 const result=spawnSync(process.execPath,["--check"],{input:script,encoding:"utf8"});
 if(result.status!==0)throw Error("Candidate Admin script syntax failed");
}
fs.writeFileSync(out,candidate,{flag:"wx",mode:0o600});
console.log("Candidate Admin ready; source unchanged.");
