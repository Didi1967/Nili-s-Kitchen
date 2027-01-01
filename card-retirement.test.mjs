import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const read=n=>fs.readFileSync(new URL(n,import.meta.url),"utf8");
test("old poster data cannot select old images even from cached records",()=>{
 const recipe={recipeCardUrls:{en:"/recipe-posters/approved/en/card.webp"},recipeCardStatuses:{en:"approved"}};
 for(const [filename,name] of [["app.js","getRecipeCardImageCandidates"],["world-cuisines.js","approvedRecipeCardUrl"]]){
  const code=read(filename).match(new RegExp("function "+name+"\\([^)]*\\)\\s*\\{[^}]+\\}"))[0];
  const result=vm.runInNewContext(code+";"+name+"(recipe)",{recipe});
  assert.equal(result.length,0);
 }
});
test("no old worker startup, old routes return retired, new route mounted first",()=>{
 const server=read("server.js");
 assert.doesNotMatch(server,/processRecipeCardGenerationQueue|runRecipeCardGenerator|recoverInterruptedRecipeCardJobs|render-modern-recipe-card/);
 assert.match(server,/app\.use\("\/recipe-posters".*status\(410\)/);
 assert.ok(server.indexOf("mountStandardCardRoutes(app")<server.indexOf('app.use(["/admin/recipe-card"'));
 assert.match(server,/recipeCardUrls:\{\},\s*recipeCardStatuses:\{\}/);
});
test("standard-first public views retain original recipe path; admin only exposes new production",()=>{
 for(const n of ["app.js","world-cuisines.js","nili-archive.js"]){
  const s=read(n);assert.ok(s.includes("/public-standard-card/"));assert.match(s,/standard-dynamic-v1/);
 }
 const admin=read("admin.html");
 assert.doesNotMatch(admin,/selected-generate|bulk-generate|recipe-card-queue\?page|reset-generation-history/);
 assert.match(admin,/startStandardGeneration/);
 for(const script of admin.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){if(script[1].trim())new vm.Script(script[1]);}
});
test("recipe card viewer lists all ten languages, only active or ready drafts can preview",()=>{
 const s=read("admin.html"),a=s.indexOf("const standardLanguageNames="),b=s.indexOf("async function openRecipeCardLanguages",a);
 const cards=[{lang:"tr",standardActive:true}],jobs=[{id:"a",lang:"en",status:"ready"},{id:"a",lang:"ru",status:"running"},{id:"b",lang:"ja",status:"ready"}];
 const rows=vm.runInNewContext(s.slice(a,b)+";standardLanguageRows(cards,jobs,'a')",{cards,jobs});
 assert.equal(rows.length,10);
 assert.equal(rows.find(r=>r.lang==="tr").active,true);
 assert.equal(rows.find(r=>r.lang==="en").draft,true);
 assert.equal(rows.find(r=>r.lang==="ru").selectable,false);
 assert.equal(rows.find(r=>r.lang==="ja").selectable,true);
 assert.equal(rows.filter(r=>r.active||r.draft).length,2);
});
