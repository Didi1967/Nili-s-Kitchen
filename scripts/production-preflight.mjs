#!/usr/bin/env node
// Read-only checks against a deployed API directory, no network requests.
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {createCatalogGuard} from "../ai/production-catalog.mjs";
const live=path.resolve(process.argv[2]||".");
const require=createRequire(path.join(live,"package.json"));
const dotenv=require("dotenv");
const env=dotenv.parse(fs.readFileSync(path.join(live,".env")));
const storage=path.resolve(live,env.NILI_STORAGE_ROOT||".");
const xlsx=require("xlsx");
const required=["OPENAI_API_KEY","MODELARK_API_KEY","MODELARK_VIDEO_MODEL","NILI_AI_RECIPE_MODEL"];
let failed=false;
for(const key of required){const ok=Boolean(String(env[key]||"").trim());console.log(key+": "+(ok?"OK":"MISSING"));if(!ok)failed=true;}
console.log("Automatic photo model: "+(env.NILI_AI_IMAGE_MODEL?"OK":"MISSING (manual photo required)"));
console.log("SMTP: "+(env.SMTP_USER&&env.SMTP_PASS&&(env.ALERT_EMAIL||env.ADMIN_EMAIL||env.SMTP_USER)?"OK":"MISSING"));
const catalog=createCatalogGuard({masterFile:path.join(storage,"excel-master","nilis-kitchen-professional-master.xlsx"),xlsx,files:[
 path.join(storage,"approved-recipes","approved_recipes.json"),path.join(storage,"pending-recipes","pending_recipes.json"),path.join(storage,"recipe-catalog","catalog.json")]});
try{console.log("Catalog title entries: "+catalog.history().length);}catch(e){console.error("Catalog validation FAILED:",e.message);failed=true;}
if(failed)process.exitCode=1;else console.log("Read-only preflight passed. No paid calls, no writes.");
