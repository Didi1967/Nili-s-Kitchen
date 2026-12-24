#!/usr/bin/env node
// Creates a candidate only. Never changes source/live files or restarts PM2.
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
const repo=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function uniqueReplace(text,anchor,replacement){
 if(text.split(anchor).length!==2)throw Error("Missing or repeated insertion anchor: "+anchor);
 return text.replace(anchor,replacement);
}
const decode=p=>fs.readFileSync(p,"utf8");
const digest=b=>createHash("sha256").update(b).digest("hex");
const opts=new Map();
for(let i=2;i<process.argv.length;i+=2){
 const key=process.argv[i],value=process.argv[i+1];
 if(!["--server","--admin","--out"].includes(key)||!value||opts.has(key))throw Error("Usage: --server CURRENT_SERVER [--admin CURRENT_ADMIN] --out NEW_DIRECTORY");
 opts.set(key,value);
}
const output=opts.get("--out");
if(!output||!opts.get("--server"))throw Error("Server and output directory are required");
const out=path.resolve(output);
if(fs.existsSync(out))throw Error("Output directory must not exist");
const liveServer=decode(opts.get("--server"));
if(liveServer.includes("createProductionIntegration"))throw Error("Production already present; inspect instead");
const target=decode(path.join(repo,"server.js"));
const importAnchor='import {mountAiRoutes} from "./ai/admin-routes.mjs";';
const importBlock=target.slice(target.indexOf(importAnchor),target.indexOf('import express from "express";')).trimEnd();
if(!importBlock.includes('mountProductionRoutes')||!importBlock.includes('productionXlsx'))throw Error("Release server imports not found");
const mountAnchor='  mountAiRoutes(app,{videoQueue,videoProvider,recipeClient});';
const auth='app.use("/admin", requireAdmin);';
if(liveServer.split(auth).length!==2||liveServer.indexOf(auth)>liveServer.indexOf(mountAnchor))throw Error("Admin authentication order not verified");
const mountStart=target.indexOf(mountAnchor);
const mountEnd=target.indexOf('\n}\n\n\nlet activeRecipeCardGeneratorChild',mountStart);
if(mountStart<0||mountEnd<0)throw Error("Production mount block not found");
let candidate=uniqueReplace(liveServer,importAnchor,importBlock);
candidate=uniqueReplace(candidate,mountAnchor,target.slice(mountStart,mountEnd));
let adminCandidate=null,adminSource=null;
if(opts.has("--admin")){
 adminSource=decode(opts.get("--admin"));
 if(adminSource.includes('id="productionStatus"'))throw Error("Production Admin already present");
 const targetAdmin=decode(path.join(repo,"admin.html"));
 const anchor='<section id="panelAi" class="admin-tab-panel">';
 const start=targetAdmin.indexOf(anchor),end=targetAdmin.indexOf('<div class="admin-table-card"><h2>Seedance Video Studio',start);
 const scriptStart=targetAdmin.lastIndexOf('<script>\n(()=>{\nconst el=id=>document.getElementById(id);\nconst root=el("productionBatches")');
 const scriptEnd=targetAdmin.indexOf('</script>',scriptStart)+9;
 if(start<0||end<0||scriptStart<0||scriptEnd<9||!adminSource.includes('id="tabAi"')||!adminSource.includes('function adminFetch'))throw Error("Admin prerequisites missing");
 adminCandidate=uniqueReplace(adminSource,anchor,targetAdmin.slice(start,end));
 adminCandidate=uniqueReplace(adminCandidate,'</body>',targetAdmin.slice(scriptStart,scriptEnd)+'\n</body>');
}
fs.mkdirSync(out,{mode:0o700});
fs.writeFileSync(path.join(out,"server.js"),candidate,{mode:0o600});
fs.cpSync(path.join(repo,"ai"),path.join(out,"ai"),{recursive:true});
if(adminCandidate)fs.writeFileSync(path.join(out,"admin.html"),adminCandidate,{mode:0o600});
const manifest={sourceServerSha256:digest(liveServer),candidateServerSha256:digest(candidate),...(adminCandidate?{sourceAdminSha256:digest(adminSource),candidateAdminSha256:digest(adminCandidate)}:{})};
fs.writeFileSync(path.join(out,"manifest.json"),JSON.stringify(manifest,null,2),{mode:0o600});
for(const args of [["--check",path.join(out,"server.js")],["--test",...fs.readdirSync(path.join(out,"ai")).filter(n=>n.endsWith(".test.mjs")).map(n=>path.join(out,"ai",n))]]){
 const r=spawnSync(process.execPath,args,{stdio:"inherit"});if(r.status!==0)throw Error("Candidate validation failed; DO NOT DEPLOY");
}
if(adminCandidate){
 const scripts=[...adminCandidate.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
 for(const [,script] of scripts){
  const r=spawnSync(process.execPath,["--check"],{input:script,encoding:"utf8"});if(r.status!==0)throw Error("Admin syntax validation failed; DO NOT DEPLOY");
 }
}
console.log("Candidate syntax and unit tests passed. No live files changed.");
console.log(JSON.stringify(manifest,null,2));
