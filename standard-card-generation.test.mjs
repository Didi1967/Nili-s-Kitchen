import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {planStandardGeneration,planMissingCatalog,mountStandardGeneration} from "./standard-card-generation.mjs";
import {mountStandardCardRoutes,STANDARD_CARD_VERSION,semanticRevision} from "./standard-recipe-card.mjs";
const raw=()=>({id:"recipe",importRecipeId:"NK-000001",status:"approved",title:"Deneme",adminIngredientsTr:"100 g un",adminInstructionsTr:"Karıştır.",image:"/food.jpg",recipeCardUrls:{tr:"/legacy.jpg"},standardCardLanguages:{de:{version:STANDARD_CARD_VERSION}}});
test("plan skips active cards and excludes hidden/missing recipes, TR no API",()=>{
 const p=planStandardGeneration([raw()],["recipe","absent"],["tr","de","en"],r=>r.image);assert.equal(p.tasks.length,2);assert.equal(p.skipped,1);assert.equal(p.blocked,3);assert.equal(p.calls,1);assert.ok(p.estimate>0);
 assert.throws(()=>planStandardGeneration([raw()],["recipe"],["en","en"],r=>r.image));
 assert.throws(()=>planStandardGeneration([raw()],Array.from({length:501},(_,i)=>String(i)),["en"],r=>r.image));
});
function setup({reject=false,qaFail=false,alwaysFail=false,failEnglish=false,rejectCorrection=false,initialRecipes=null,rejectAt=[],httpStatus=null}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nk-standard-generation-")),file=path.join(dir,"jobs.json");
 let recipes=initialRecipes||[raw()],paid=0,writes=0,allowBad=false;const requests=[];
 const auth=()=>{},routes=new Map(),app={get:(p,...f)=>routes.set("get"+p,f),post:(p,...f)=>routes.set("post"+p,f)};
 const opts={readRecipes:()=>recipes,writeRecipes:r=>{recipes=r;writes++},mapRecipe:r=>r,resolvePhoto:r=>r.image,resolveFlag:()=>({flag:"",label:"Country"}),assetBase:"https://api.niliskitchen.com",validate:(_src,v)=>v.title==="BAD"&&!allowBad?["title contains Turkish text"]:[]};
 mountStandardGeneration(app,{...opts,requireAdmin:auth,file,key:()=>"fake",request:async(payload)=>{requests.push(payload);paid++;if(reject||rejectAt.includes(paid)||(rejectCorrection&&payload.messages[1].content.includes("qaFeedback"))){const error=Error("timeout");if(httpStatus)error.status=httpStatus;throw error;}return {usage:{prompt_tokens:100,completion_tokens:100},finish:"stop",content:JSON.stringify({title:(alwaysFail||(qaFail&&paid===1)||(failEnglish&&payload.messages[0].content.includes("to English.")))?"BAD":"Test English",ingredients:["100 g flour"],steps:["Mix."],country:"Country",category:"Category",region:""})}}});
 mountStandardCardRoutes(app,{...opts,localize:()=>{throw Error("Must not translate on view")},recipeSteps:r=>r.steps,provider:()=>"openai"});
 const call=async(method,p,body={},params={},query={})=>{const h=routes.get(method+p);if(p.startsWith("/admin/standard-generation"))assert.equal(h[0],auth);
 const res={code:200,set(){return this},status(n){this.code=n;return this},json(data){this.data=data;return this}};await h.at(-1)({body,params,query},res);return res};
 const status=()=>call("get","/admin/standard-generation/status");
 const wait=async()=>{for(let n=0;n<100;n++){const r=await status();if(r.data.batch?.status!=="running")return r.data.batch;await new Promise(r=>setTimeout(r,5))}throw Error("wait timeout")};
 return {call,status,wait,allowBad:()=>{allowBad=true},recipes:()=>recipes,paid:()=>paid,writes:()=>writes,requests,cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
test("explicit budget confirmation, batch persisted, draft preview and manual publication, no later provider call",async()=>{
 const t=setup();try{
 const body={ids:["recipe"],languages:["tr","en","de"]};
 const p=(await t.call("post","/admin/standard-generation/plan",body)).data;
 assert.equal(t.paid(),0);assert.equal(p.count,2);
 assert.equal((await t.call("post","/admin/standard-generation/start",{...body,token:p.token})).code,409);
 assert.equal(t.paid(),0);
 const started=await t.call("post","/admin/standard-generation/start",{...body,token:p.token,confirm:true});assert.equal(started.code,200);
 const batch=await t.wait();assert.equal(batch.jobs.filter(j=>j.status==="ready").length,2);assert.equal(t.paid(),1);assert.equal(t.writes(),0);
 assert.equal((await t.call("get","/admin/standard-generation/preview/:id/:lang",{}, {id:"recipe",lang:"en"})).code,200);
 assert.equal((await t.call("post","/admin/standard-generation/start",{...body,token:p.token,confirm:true})).code,409);
 const approve=await t.call("post","/admin/standard-generation/approve",{batchId:batch.id,confirm:true});assert.equal(approve.data.published,2);assert.equal(t.writes(),1);
 assert.equal(t.recipes()[0].recipeCardUrls.tr,"/legacy.jpg");
 const card=await t.call("get","/public-standard-card/:id",{}, {id:"recipe"},{lang:"en"});assert.equal(card.code,200);assert.match(card.data.html,/Test English/);assert.equal(t.paid(),1);
 assert.equal((await t.call("post","/admin/standard-generation/plan",body)).data.count,0);
 }finally{t.cleanup()}
});
test("isolated ambiguous request reserves cost but later independent cards continue without retry",async()=>{
 const t=setup({rejectAt:[1]});try{
  const b={ids:["recipe"],languages:["en","fr","es"]},base="/admin/standard-generation";
  const p=(await t.call("post",base+"/plan",b)).data;
  await t.call("post",base+"/start",{...b,token:p.token,confirm:true});const batch=await t.wait();
  assert.equal(batch.status,"finished");assert.deepEqual(batch.jobs.map(j=>j.status),["failed","ready","ready"]);
  assert.equal(batch.jobs[0].attempts,1);assert.equal(batch.uncertainRequests,1);assert.match(batch.jobs[0].error,/devam ediyor/);
  assert.ok(batch.reserve>0);assert.ok(batch.spent+batch.reserve<=batch.estimate);assert.equal(t.paid(),3);assert.equal(t.writes(),0);
 }finally{t.cleanup()}
});

test("systemic auth or quota error immediately stops paid requests; repeated ambiguity trips at three",async()=>{
 for(const httpStatus of [401,403,429,null]){
  const t=setup({reject:true,httpStatus});try{
   const b={ids:["recipe"],languages:["en","fr","es","pt","ru"]},base="/admin/standard-generation";
   const p=(await t.call("post",base+"/plan",b)).data;
   await t.call("post",base+"/start",{...b,token:p.token,confirm:true});const batch=await t.wait();
   const n=httpStatus?1:3;
   assert.equal(batch.status,"stopped");assert.equal(batch.uncertainRequests,n);assert.equal(t.paid(),n);
   assert.deepEqual(batch.jobs.map(j=>j.status),[...Array(n).fill("failed"),...Array(5-n).fill("cancelled")]);
   assert.ok(batch.haltReason);assert.ok(batch.reserve>0);assert.ok(batch.spent+batch.reserve<=batch.estimate);assert.equal(t.writes(),0);
  }finally{t.cleanup()}
 }
});

test("420-card incident at request 173 does not stop the remaining 247 cards",async()=>{
 const recipes=Array.from({length:420},(_,i)=>({...raw(),id:String(i),standardCardLanguages:{}}));
 const t=setup({initialRecipes:recipes,rejectAt:[173]});try{
  const b={bulk:true,languages:["en"]},base="/admin/standard-generation";
  const p=(await t.call("post",base+"/plan",b)).data;assert.equal(p.count,420);
  await t.call("post",base+"/start",{...b,token:p.token,confirm:true});const batch=await t.wait();
  assert.equal(batch.status,"finished");assert.equal(t.paid(),420);assert.equal(batch.uncertainRequests,1);
  assert.equal(batch.jobs.filter(j=>j.status==="ready").length,419);assert.equal(batch.jobs[172].status,"failed");
  assert.equal(batch.jobs[419].status,"ready");assert.equal(t.writes(),0);assert.ok(batch.spent+batch.reserve<=batch.estimate);
 }finally{t.cleanup()}
});

test("500 card page supported, capped estimate; 501 rejected",()=>{
 const rows=Array.from({length:50},(_,i)=>({...raw(),id:String(i),standardCardLanguages:{}}));
 const p=planStandardGeneration(rows,rows.map(r=>r.id),["tr","en","de","fr","es","pt","ru","ar","ja","zh"],r=>r.image);
 assert.equal(p.tasks.length,500);assert.equal(p.calls,450);assert.ok(p.estimate<=1.5);assert.ok(p.initialEstimate<=p.estimate);
});
test("one paid QA correction with feedback and no second publication",async()=>{
 for(const alwaysFail of [false,true]){
  const t=setup({qaFail:true,alwaysFail});try{
   const b={ids:["recipe"],languages:["en"]};const p=(await t.call("post","/admin/standard-generation/plan",b)).data;
   assert.ok(p.estimate>p.initialEstimate);await t.call("post","/admin/standard-generation/start",{...b,token:p.token,confirm:true});const batch=await t.wait();
   assert.equal(t.paid(),2);assert.match(JSON.parse(t.requests[1].messages[1].content).qaFeedback,/title contains Turkish text/);assert.equal(batch.jobs[0].attempts,2);assert.equal(t.writes(),0);
   assert.equal(batch.jobs[0].status,alwaysFail?"failed":"ready");
   if(alwaysFail)assert.match(batch.jobs[0].error,/title contains Turkish text/);
  }finally{t.cleanup()}
 }
});

test("Arepa cornmeal validates in all nine translated languages; wrong grain stays blocked",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 const source={title:"Arepa",ingredients:["2 su bardağı ön pişirilmiş mısır unu"],steps:["Karıştır."]};
 const languages={
 en:["Arepa","2 cups pre-cooked cornmeal","Mix."],
 de:["Arepa","2 Tassen vorgekochtes Maismehl","Mischen."],
 fr:["Arepa","2 tasses de farine de maïs précuite","Mélanger."],
 es:["Arepa","2 tazas de harina de maíz precocida","Mezclar."],
 pt:["Arepa","2 xícaras de farinha de milho pré-cozida","Misture."],
 ru:["Арепа","2 стакана предварительно приготовленной кукурузной муки","Смешайте."],
 ar:["أريبا","كوبان من دقيق الذرة المطبوخ مسبقًا","اخلط."],
 ja:["アレパ","加熱済みコーンミール 2カップ","混ぜる。"],
 zh:["阿雷帕","2杯预煮玉米粉","混合。"]
 };
 for(const [lang,[title,ingredient,step]] of Object.entries(languages))assert.deepEqual(translationIssues(source,{title,ingredients:[ingredient],steps:[step]},lang),[],lang);
 for(const ingredient of ["2 cups wheat flour","2 cups flour","2 cups cornstarch"])assert.match(translationIssues(source,{title:"Arepa",ingredients:[ingredient],steps:["Mix."]},"en").join(),/mistranslates corn flour/);
 const plain={...source,ingredients:["2 su bardağı un"]};
 assert.match(translationIssues(plain,{title:"Arepa",ingredients:["2 cups cornmeal"],steps:["Mix."]},"en").join(),/mistranslates flour/);
});

test("Quiche Lorraine Arabic cured bacon is valid; unrelated or invented meat remains blocked",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 const src={title:"Quiche Lorraine",ingredients:["200 g bacon/jambon","3 yumurta"],steps:["Baconu tavada hafif çıtırlaştırın.","Yumurtaları çırpın."]};
 const correct={title:"كيش لورين",ingredients:["200 غ من لحم الخنزير المقدد","3 بيضات"],steps:["حمّر لحم الخنزير المقدد قليلاً في المقلاة.","اخفق البيض."]};
 assert.deepEqual(translationIssues(src,correct,"ar"),[]);
 for(const bad of [
 {...correct,ingredients:["200 غ من لحم خنزير","3 بيضات"]},
 {...correct,ingredients:["200 غ من لحم الخنزير المقدد والدجاج","3 بيضات"]},
 {...correct,steps:[correct.steps[0],"اخفق البيض وأضف لحم الخنزير."]},
 ])assert.match(translationIssues(src,bad,"ar").join(),/invents a meat type/);
 const plain={title:"Tarif",ingredients:["200 g kıyma"],steps:["Pişirin."]};
 assert.match(translationIssues(plain,{title:"وصفة",ingredients:["200 غ لحم الخنزير المقدد"],steps:["اطبخ."]},"ar").join(),/invents a meat type/);
});

test("Döner name and lavaş are preserved only where present in source; unlocalized prose still fails",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 const src={title:"Döner Kebab",ingredients:["lavaş/pide, domates, soğan"],steps:["Lavaş, pide veya pilavla servis edin."]};
 const good={
 en:["Döner Kebab","Lavaş/pita bread, tomatoes, onion","Serve with lavaş, pide or rice."],
 de:["Döner Kebab","Lavaş/Pide, Tomaten, Zwiebel","Mit Lavaş, Pide oder Reis servieren."],
 fr:["Döner Kebab","Lavaş/pide, tomates, oignon","Servir avec du lavaş, du pide ou du riz."],
 pt:["Döner Kebab","Lavaş/pide, tomates, cebola","Sirva com lavaş, pide ou arroz."],
 };
 for(const [lang,[title,ingredient,step]] of Object.entries(good))assert.deepEqual(translationIssues(src,{title,ingredients:[ingredient],steps:[step]},lang),[],lang);
 for(const candidate of [
 {title:"Döner Kebab",ingredients:["lavaş/pide, domates, soğan"],steps:["Serve with rice."]},
 {title:"Döner Kebab",ingredients:["Lavaş/pita bread, tomatoes, onion"],steps:["Lavaş, pide servis edin."]},
 {title:"Döner Kebab",ingredients:["Lavaş/pita bread, tomatoes, onion"],steps:["Lavaş, pide veya pilavla servis edin."]},
 ])assert.ok(translationIssues(src,candidate,"en").length);
 assert.ok(translationIssues({...src,ingredients:["domates, soğan"]},{title:"Döner Kebab",ingredients:["Lavaş, tomatoes, onion"],steps:["Serve with rice."]},"en").length);
 assert.match(translationIssues(src,{title:"Döner Kebab",ingredients:["лавaш, помидоры, лук"],steps:["Подавайте с рисом."]},"ru").join(),/title is not in ru script/);
 assert.deepEqual(translationIssues({...src,title:"İskender Kebap"},{title:"İskender Kebap",ingredients:["Lavash/pita bread, tomatoes, onion"],steps:["Serve with rice."]},"en"),[]);
});

test("exact failed pairs, glossary and archived failures survive a new batch",async()=>{
 const t=setup({alwaysFail:true});try{
 const base="/admin/standard-generation", b={ids:["recipe"],languages:["en","fr"]};
 const start=async body=>{const plan=(await t.call("post",base+"/plan",body)).data;assert.ok(plan.success);assert.equal((await t.call("post",base+"/start",{...body,token:plan.token,confirm:true})).code,200);return t.wait()};
 await start(b);
 assert.equal((await t.call("get",base+"/qa")).data.total,2);
 assert.equal((await t.call("post",base+"/qa/glossary",{action:"save",lang:"en",source:"un",target:"flour"})).code,409);
 assert.equal((await t.call("post",base+"/qa/glossary",{action:"save",lang:"en",source:"un",target:"flour",confirm:true})).code,200);
 const before=t.paid();const batch=await start({pairs:[{id:"recipe",lang:"en"}]});
 assert.equal(batch.jobs.length,1);assert.equal(batch.jobs[0].lang,"en");assert.equal(t.paid()-before,2);
 assert.deepEqual(JSON.parse(t.requests[before].messages[1].content).approvedTerms,[{source:"un",target:"flour"}]);
 assert.equal(batch.jobs[0].status,"failed");
 const rows=(await t.call("get",base+"/qa")).data.rows;assert.equal(rows.length,2);assert.ok(rows.some(r=>r.lang==="fr"));
 assert.equal((await t.call("post",base+"/plan",{pairs:[{id:"recipe",lang:"ja"}]})).code,409);
 }finally{t.cleanup()}
});
test("manual translation correction must pass QA and explicit approval; no paid call or other language change",async()=>{
 const t=setup({alwaysFail:true});try{
 const base="/admin/standard-generation",b={ids:["recipe"],languages:["en"]};
 const p=(await t.call("post",base+"/plan",b)).data;
 await t.call("post",base+"/start",{...b,token:p.token,confirm:true});await t.wait();
 const paid=t.paid(),before=t.recipes()[0].standardCardLanguages.de;
 const d=await t.call("get",base+"/qa/:id/:lang",{}, {id:"recipe",lang:"en"});assert.equal(d.data.row.candidate.title,"BAD");
 const translation={title:"Test English",ingredients:["100 g flour"],steps:["Mix."],country:"Country",category:"Category",region:""};
 assert.equal((await t.call("post",base+"/qa/preview",{id:"recipe",lang:"en",translation:{...translation,title:"BAD"}})).code,409);
 const preview=await t.call("post",base+"/qa/preview",{id:"recipe",lang:"en",translation});assert.equal(preview.code,200,JSON.stringify(preview.data));
 assert.equal(t.writes(),0);
 assert.equal((await t.call("post",base+"/qa/approve",{token:preview.data.token})).code,409);
 assert.equal((await t.call("post",base+"/qa/approve",{token:preview.data.token,confirm:true})).code,200);
 assert.equal(t.paid(),paid);assert.equal(t.writes(),1);assert.deepEqual(t.recipes()[0].standardCardLanguages.de,before);
 assert.equal((await t.call("get",base+"/qa")).data.total,0);
 assert.equal((await t.call("get",base+"/qa",{},{},{all:"1"})).data.rows[0].status,"resolved");
 }finally{t.cleanup()}
});
test("exact selections do not create cross products and terms match whole words",()=>{
 const rows=[raw(),{...raw(),id:"two",adminIngredientsTr:"100 g bulgur"}];
 const p=planStandardGeneration(rows,null,null,r=>r.image,[{id:"recipe",lang:"en"},{id:"two",lang:"fr"}],[{lang:"en",source:"un",target:"flour"},{lang:"fr",source:"bul",target:"wrong"}]);
 assert.equal(p.tasks.length,2);assert.equal(p.tasks[0].guidance.length,1);assert.deepEqual(p.tasks[1].guidance,[]);
 assert.throws(()=>planStandardGeneration(rows,null,null,r=>r.image,[{id:"recipe",lang:"en"},{id:"recipe",lang:"en"}]));
});

test("Harees: shared preferred wheat names pass QA for all nine translated languages and reject literal dish-purpose translations",async()=>{
 const {culinaryGuidance,translationIssues}=await import("./card-localization-validation.mjs");
 const source={title:"Harees",ingredients:["250 g aşurelik buğday"],steps:["Karıştır."]};
 const translations={
  en:["Harees","Mix."],de:["Harees","Mischen."],fr:["Harees","Mélanger."],
  es:["Harees","Mezclar."],pt:["Harees","Misture."],ru:["Харис","Смешайте."],
  ar:["هريس","اخلط."],ja:["ハリース","混ぜる。"],zh:["哈里斯","混合。"]
 };
 for(const [lang,[title,step]] of Object.entries(translations)){
  const [term]=culinaryGuidance(source,lang);
  assert.equal(term.source,"aşurelik buğday",lang);
  assert.deepEqual(translationIssues(source,{title,ingredients:["250 g "+term.target],steps:[step]},lang),[],lang);
 }
 for(const [lang,wrong] of [["en","wheat for ashure"],["de","Weizen für Aşure"],["fr","blé pour aşure"],["en","bulgur"]]){
  const [title,step]=translations[lang];
  assert.match(translationIssues(source,{title,ingredients:["250 g "+wrong],steps:[step]},lang).join(),/mistranslates ashureWheat/);
 }
 assert.deepEqual(culinaryGuidance(source,"tr"),[]);
});

test("regional vocabulary enters the actual plan, preserves source-aligned names and does not exempt untranslated prose",async()=>{
 const {culinaryGuidance,translationIssues}=await import("./card-localization-validation.mjs");
 const src={title:"Döner Kebab",ingredients:["lavaş","100 g tel kadayıf","nar ekşisi"],steps:["Lavaşla servis edin."]};
 assert.deepEqual(culinaryGuidance(src,"en").map(t=>t.source),["lavaş","Döner Kebab","tel kadayıf","nar ekşisi"]);
 const [task]=planStandardGeneration([{...raw(),title:src.title,adminIngredientsTr:src.ingredients.join("\n"),adminInstructionsTr:src.steps.join("\n")}],["recipe"],["en"],r=>r.image,null,[{lang:"en",source:"lavaş",target:"wrong"},{lang:"en",source:"nar ekşisi",target:"wrong"}]).tasks;
 assert.ok(task.guidance.some(g=>g.source==="lavaş"&&g.target==="lavash"));
 assert.ok(!task.guidance.some(g=>g.target==="wrong"));
 const plain={title:"Tarhana",ingredients:["100 g tel kadayıf"],steps:["Karıştır."]};
 assert.deepEqual(translationIssues(plain,{title:"Tarhana",ingredients:["100 g tel kadayıf"],steps:["Mix."]},"en"),[]);
 assert.ok(translationIssues(plain,{title:"Tarhana",ingredients:["100 g tel kadayıf ve şeker"],steps:["Mix."]},"en").length);
 assert.ok(translationIssues({...plain,ingredients:["100 g un"]},{title:"Tarhana",ingredients:["100 g tel kadayıf"],steps:["Mix."]},"en").length);
 assert.ok(translationIssues(src,{title:"Döner Kebab",ingredients:["Lavash","100 g kataifi","nar ekşisi"],steps:["Serve with lavash."]},"en").length);
});


test("Quesadilla flour-or-corn tortillas: all nine languages, both alternatives, ordinary flour unaffected",async()=>{
 const {culinaryGuidance,translationIssues}=await import("./card-localization-validation.mjs");
 const src={title:"Quesadilla",ingredients:["8 un veya mısır tortilla"],steps:["Karıştır."]};
 const fixtures={en:["Quesadilla","Mix."],de:["Quesadilla","Mischen."],fr:["Quesadilla","Mélanger."],es:["Quesadilla","Mezclar."],pt:["Quesadilla","Misture."],ru:["Кесадилья","Смешайте."],ar:["كيساديلا","اخلط."],ja:["ケサディーヤ","混ぜる。"],zh:["墨西哥夹饼","混合。"]};
 for(const [lang,[title,step]] of Object.entries(fixtures)){
  const [term]=culinaryGuidance(src,lang);assert.equal(term.source,"un veya mısır tortilla");
  assert.deepEqual(translationIssues(src,{title,ingredients:["8 "+term.target],steps:[step]},lang),[],lang);
 }
 for(const ingredient of ["8 кукурузных тортильяс","8 пшеничных и кукурузных тортильяс","8 пшеничных или кукурузных","8 пшеничной или кукурузной муки"]){
  assert.match(translationIssues(src,{title:"Кесадилья",ingredients:[ingredient],steps:["Смешайте."]},"ru").join(),/mistranslates flour-or-corn tortillas/);
 }
 assert.match(translationIssues({...src,ingredients:["8 g un"]},{title:"Кесадилья",ingredients:["8 пшеничных тортильяс"],steps:["Смешайте."]},"ru").join(),/mistranslates flour/);
});

test("failed QA correction must not delay or cancel other first-pass cards",async()=>{
 for(const rejectCorrection of [false,true]){
  const t=setup({failEnglish:true,rejectCorrection});try{
   const b={ids:["recipe"],languages:["en","fr"]};
   const p=(await t.call("post","/admin/standard-generation/plan",b)).data;
   await t.call("post","/admin/standard-generation/start",{...b,token:p.token,confirm:true});
   const batch=await t.wait();
   assert.equal(batch.jobs[0].status,"failed");
   assert.equal(batch.jobs[1].status,"ready");
   assert.equal(batch.status,"finished");
   assert.equal(batch.uncertainRequests,rejectCorrection?1:0);
   assert.equal(t.paid(),3);
   assert.match(t.requests[0].messages[0].content,/to English/);
   assert.match(t.requests[1].messages[0].content,/to French/);
   assert.match(JSON.parse(t.requests[2].messages[1].content).qaFeedback,/title contains Turkish text/);
   assert.equal(t.writes(),0);
   assert.ok(batch.spent+batch.reserve<=batch.estimate);
  }finally{t.cleanup()}
 }
});

test("reported Egusi and Hoppers Chinese flour, Kibbeh Arabic allspice, source-aligned Mantı name",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 const cases=[
  ["zh","Egusi Soup","埃古西汤","1 su bardağı egusi/kabak çekirdeği unu","1 杯埃古西籽 / 南瓜籽粉","混合。","1 杯面粉"],
  ["zh","Hoppers","漏斗饼","2 su bardağı pirinç unu","2杯米粉","混合。","2杯小麦粉"],
  ["ar","Kibbeh","كبة","1 çay kaşığı yenibahar","ملعقة صغيرة من البهار الإفرنجي","اخلط.","ملعقة صغيرة من الفلفل الأسود"]
 ];
 for(const [lang,title,localizedTitle,ingredient,target,step,wrong] of cases){
  const src={title,ingredients:[ingredient],steps:["Karıştır."]};
  const v={title:localizedTitle,ingredients:[target],steps:[step]};
  assert.deepEqual(translationIssues(src,v,lang),[],title);
  assert.ok(translationIssues(src,{...v,ingredients:[wrong]},lang).length,title);
  if(title==="Hoppers")assert.ok(translationIssues(src,{...v,ingredients:["2杯玉米粉"]},lang).length);
 }
 const src={title:"Mantı",ingredients:["100 g un"],steps:["Mantıyı pişirin."]};
 const v={title:"Mantı",ingredients:["100 g de farine"],steps:["Faites cuire les mantı."]};
 assert.deepEqual(translationIssues(src,v,"fr"),[]);
 assert.ok(translationIssues(src,{...v,steps:["Mantıyı pişirin."]},"fr").length);
 assert.ok(translationIssues({...src,steps:["Pişirin."]},v,"fr").length);
});

test("regional dish names across five Latin target languages, native French and German titles",async()=>{
 const {translationIssues,culinaryGuidance}=await import("./card-localization-validation.mjs");
 const names=["Cağ Kebabı","İzmir Köfte","Harput Köftesi","Tandır Kebabı","Acem Pilavı","İç Pilav","Kulak Çorbası","Arabaşı","Lor Dolması","Şıhıl Mahşi","Dolanger"];
 const fixtures={en:["100 g flour","Prepare"],de:["100 g Mehl","Bereiten Sie"],fr:["100 g de farine","Préparez"],es:["100 g de harina","Prepare"],pt:["100 g de farinha","Prepare"]};
 for(const name of names)for(const [lang,[ingredient,verb]] of Object.entries(fixtures)){
  const src={title:name,ingredients:["100 g un"],steps:[name+" hazırlayın.","Servis edin."]};
  const v={title:name,ingredients:[ingredient],steps:[verb+" "+name+".",lang==="de"?"Servieren.":lang==="fr"?"Servez.":lang==="es"?"Sirva.":lang==="pt"?"Sirva.":"Serve."]};
  assert.deepEqual(translationIssues(src,v,lang),[],name+" "+lang);
  assert.ok(culinaryGuidance(src,lang).some(g=>g.source===name),name+" "+lang);
  assert.match(translationIssues(src,{...v,steps:[src.steps[0],v.steps[1]]},lang).join(),/step 1 contains Turkish text/);
 }
 for(const [title,lang,ingredient,step] of [
  ["Salade Niçoise","fr","100 g de farine","Mélangez."],["Petits Farcis Niçois","fr","100 g de farine","Mélangez."],
  ["Königsberger Klopse","de","100 g Mehl","Mischen."],["Grünkohl mit Pinkel","de","100 g Mehl","Mischen."],["Tiroler Gröstl","de","100 g Mehl","Mischen."],
  ["Crêpes Suzette","fr","100 g de farine","Mélangez."],["Käsespätzle","de","100 g Mehl","Mischen."],["Rösti","de","100 g Mehl","Mischen."]
 ]){
  assert.deepEqual(translationIssues({title,ingredients:["100 g un"],steps:["Karıştır."]},{title,ingredients:[ingredient],steps:[step]},lang),[],title);
 }
 const source={title:"Sütlü Çorba",ingredients:["100 g un"],steps:["Karıştır."]};
 assert.match(translationIssues(source,{title:source.title,ingredients:["100 g de farine"],steps:["Mélangez."]},"fr").join(),/title was not translated/);
});

test("Kulak Çorbası exact Mantı examples; ordinary Turkish text still fails with detailed step diagnostics",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 const src={title:"Kulak Çorbası",ingredients:["600 g minik mantı"],steps:["Mantıları pişirin.","Servis edin."]};
 for(const [lang,ingredient,step,end] of [
  ["de","600 g kleine Mantı (türkische Teigtaschen)","Kochen Sie die Mantı.","Servieren."],
  ["fr","600 g de mini raviolis mantı","Faites cuire les mantı.","Servez."],
  ["es","600 g de mini mantı","Cueza los mantı.","Sirva."],
  ["pt","600 g de pequenos mantı","Coza os mantı.","Sirva."]
 ]){
  const v={title:src.title,ingredients:[ingredient],steps:[step,end]};
  assert.deepEqual(translationIssues(src,v,lang),[],lang);
  assert.match(translationIssues(src,{...v,steps:[src.steps[0],end]},lang).join(),/step 1 contains Turkish text.*source: Mantıları pişirin/);
 }
});

test("Arabic allspice definite article and Spanish vine leaves with all alternatives",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 const src={title:"Yemek",ingredients:["1 çay kaşığı yenibahar"],steps:["Karıştır."]};
 for(const ingredient of ["ملعقة صغيرة من البهار الحلو","ملعقة صغيرة من البهار الإفرنجي","ملعقة صغيرة من البهار الحلو (الفلفل الإفرنجي)"]){
  assert.deepEqual(translationIssues(src,{title:"طبق",ingredients:[ingredient],steps:["اخلط."]},"ar"),[]);
 }
 assert.match(translationIssues(src,{title:"طبق",ingredients:["ملعقة صغيرة من الفلفل الأسود"],steps:["اخلط."]},"ar").join(),/mistranslates allspice/);
 const leaves={title:"Capuns",ingredients:["12-16 adet dolmalık sebze, lahana/pazı/taro yaprağı veya asma yaprağı"],steps:["Hazırlayın."]};
 for(const ingredient of ["12-16 unidades de verduras para rellenar, hojas de col/acelga/taro o de vid","12-16 verduras para rellenar, hojas de col/acelga/taro o de vid","12-16 hojas de repollo, acelga, taro o parra"]){
  assert.deepEqual(translationIssues(leaves,{title:"Capuns",ingredients:[ingredient],steps:["Prepare."]},"es"),[]);
 }
 assert.match(translationIssues(leaves,{title:"Capuns",ingredients:["12-16 hojas de vid"],steps:["Prepare."]},"es").join(),/mistranslates grapeLeaves alternatives/);
});

test("Japanese source-supported names and units do not invent lamb; standalone lamb remains blocked",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 for(const [title,target] of [["Clam Chowder","クラムチャウダー"],["Flammkuchen","フラムクーヘン"],["Bramboráky","ブラムボラーキ"],["Żurek","ジュレック"],["Tiroler Gröstl","チロル風グルストル"]]){
  const src={title,ingredients:["100 g un"],steps:["Karıştır."]};
  const v={title:target,ingredients:["100 グラムの小麦粉"],steps:["混ぜる。"]};
  assert.deepEqual(translationIssues(src,v,"ja"),[],title);
  for(const bad of ["ラム肉を加える。","ラムを加える。","牛肉を加える。"]){
   assert.match(translationIssues(src,{...v,steps:[bad]},"ja").join(),/invents a meat type/,title);
  }
  assert.deepEqual(translationIssues(src,{...v,ingredients:["100 グ ラムの小麦粉"]},"ja"),[],title);
 }
 assert.match(translationIssues({title:"別の料理",ingredients:["100 g un"],steps:["Karıştır."]},{title:"別の料理",ingredients:["100 g 小麦粉"],steps:["クラムを加える。"]},"ja").join(),/invents a meat type/);
});

test("English or Chinese roast beef is explicit evidence only in matching source field",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 const src={title:"Smørrebrød",ingredients:["100 g roast beef"],steps:["Servis edin."]};
 for(const [lang,title,ingredient,step,bad] of [["en","Smørrebrød","100 g roast beef","Serve.","Add chicken."],["zh","丹麦开放三明治","100克烤牛肉","上桌。","加入鸡肉。"]]){
  const v={title,ingredients:[ingredient],steps:[step]};
  assert.deepEqual(translationIssues(src,v,lang),[]);
  assert.match(translationIssues({...src,ingredients:["100 g et"]},v,lang).join(),/invents a meat type/);
  assert.match(translationIssues(src,{...v,steps:[bad]},lang).join(),/invents a meat type.*step 1/);
 }
});

test("actual regional source lines accept geography, not surrounding Turkish or invented city",async()=>{
 const {translationIssues,culinaryGuidance}=await import("./card-localization-validation.mjs");
 const rows=[
  ["İzmir Köfte","İzmir","patates ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / İzmir mutfağına özgü lezzet tabanını oluşturun.","Cook the potatoes and aromatics carefully over medium heat to create a flavor base characteristic of Turkish / İzmir cuisine.","en"],
  ["İzmir Köfte","İzmir","patates ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / İzmir mutfağına özgü lezzet tabanını oluşturun.","Garen Sie Kartoffeln und Aromaten bei mittlerer Hitze kontrolliert, um die für die Küche der Türkei / İzmir typische Geschmacksgrundlage zu schaffen.","de"],
  ["İzmir Köfte","İzmir","patates ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / İzmir mutfağına özgü lezzet tabanını oluşturun.","Cocina las patatas y los aromáticos a fuego medio y de manera controlada para crear la base de sabor característica de la cocina de Turquía / İzmir.","es"],
  ["İzmir Köfte","İzmir","patates ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / İzmir mutfağına özgü lezzet tabanını oluşturun.","Cozinhe as batatas e os aromáticos em fogo médio, controlando o cozimento, para criar a base de sabor característica da culinária da Turquia / İzmir.","pt"],
  ["Harput Köftesi","Elazığ","kıyma ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / Elazığ mutfağına özgü lezzet tabanını oluşturun.","Hackfleisch und Aromaten bei mittlerer Hitze kontrolliert garen und so die für die Küche von Türkiye / Elazığ typische Geschmacksgrundlage schaffen.","de"],
  ["Harput Köftesi","Elazığ","kıyma ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / Elazığ mutfağına özgü lezzet tabanını oluşturun.","Cocina la carne picada y los aromáticos a fuego medio y de forma controlada para crear la base de sabor propia de la cocina de Türkiye / Elazığ.","es"],
  ["Acem Pilavı","Kahramanmaraş","kuzu eti ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / Kahramanmaraş mutfağına özgü lezzet tabanını oluşturun.","Cook the lamb and aromatics carefully over medium heat to create the flavor base characteristic of the cuisine of Turkey / Kahramanmaraş.","en"],
  ["Acem Pilavı","Kahramanmaraş","kuzu eti ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / Kahramanmaraş mutfağına özgü lezzet tabanını oluşturun.","Faites cuire la viande d’agneau et les aromates à feu moyen, de manière contrôlée, pour créer la base de saveur caractéristique de la cuisine de Türkiye / Kahramanmaraş.","fr"],
  ["Acem Pilavı","Kahramanmaraş","kuzu eti ve aromatikleri orta ateşte kontrollü biçimde pişirerek Türkiye / Kahramanmaraş mutfağına özgü lezzet tabanını oluşturun.","Cozinhe a carne de cordeiro e os aromáticos em fogo médio, de forma controlada, para criar a base de sabores característica da culinária de Kahramanmaraş, na Turquia.","pt"]
 ];
 const flour={en:"flour",de:"Mehl",fr:"farine",es:"harina",pt:"farinha"};
 for(const [title,place,original,translated,lang] of rows){
  const src={title,ingredients:["100 g un"],steps:[original]};
  const v={title,ingredients:["100 g "+flour[lang]],steps:[translated]};
  assert.deepEqual(translationIssues(src,v,lang),[],title+" "+lang);
  assert.ok(culinaryGuidance(src,lang).some(g=>g.source===place));
  assert.match(translationIssues(src,{...v,steps:[translated+" Karıştırın."]},lang).join(),/step 1 contains Turkish text/);
  assert.match(translationIssues({...src,steps:["Yemeği pişirin."]},v,lang).join(),/step 1 contains Turkish text/);
 }
 const title="İzmir Köfte",src={title,ingredients:["100 g un"],steps:["İzmir Köfte yemeğini dinlendirin."]};
 assert.deepEqual(translationIssues(src,{title:"İzmir-Köfte",ingredients:["100 g Mehl"],steps:["Lassen Sie das İzmir-Köfte-Gericht ruhen."]},"de"),[]);
});

test("actual marjoram, Spanish fine corn flour, German Pul Biber, goat in Chinese and Russian dish name",async()=>{
 const {translationIssues}=await import("./card-localization-validation.mjs");
 for(const title of ["Żurek","Bramboráky"]){
  const src={title,ingredients:["1 tatlı kaşığı mercanköşk"],steps:["Karıştır."]},v={title:"料理",ingredients:["マジョラム 小さじ1"],steps:["混ぜる。"]};
  assert.deepEqual(translationIssues(src,v,"ja"),[],title);
  assert.match(translationIssues(src,{...v,ingredients:["マジョラム 小さじ1、ラム肉"]},"ja").join(),/invents a meat type/);
  assert.match(translationIssues({...src,ingredients:["1 tatlı kaşığı kekik"]},v,"ja").join(),/invents a meat type/);
 }
 const maize={title:"Sopa Paraguaya",ingredients:["300 g ince mısır unu"],steps:["Karıştır."]};
 const es={title:"Sopa Paraguaya",ingredients:["300 g de harina fina de maíz"],steps:["Mezcle."]};
 assert.deepEqual(translationIssues(maize,es,"es"),[]);
 assert.match(translationIssues(maize,{...es,ingredients:["300 g de harina fina de trigo"]},"es").join(),/mistranslates corn flour/);
 const spice={title:"Belen Tava",ingredients:["Pul biber, kekik, tuz, karabiber"],steps:["Karıştır."]};
 const de={title:"Belen Tava",ingredients:["Pul Biber, Thymian, Salz, schwarzer Pfeffer"],steps:["Mischen."]};
 assert.deepEqual(translationIssues(spice,de,"de"),[]);
 assert.match(translationIssues(spice,{...de,ingredients:["Pul Biber, kekik, Salz, schwarzer Pfeffer"]},"de").join(),/contains Turkish text/);
 assert.match(translationIssues({...spice,ingredients:["kekik, tuz, karabiber"]},de,"de").join(),/contains Turkish text/);
 const goat={title:"Chivo Guisado",ingredients:["500 g keçi eti"],steps:["Eti pişirin."]};
 const zh={title:"多米尼加炖山羊肉",ingredients:["500克山羊肉"],steps:["煮山羊肉。"]};
 assert.deepEqual(translationIssues(goat,zh,"zh"),[]);
 assert.match(translationIssues(goat,{...zh,ingredients:["500克猪肉"]},"zh").join(),/invents a meat type/);
 assert.match(translationIssues({...goat,title:"Et",ingredients:["500 g et"]},zh,"zh").join(),/invents a meat type/);
 const ru={title:"Analı Kızlı",ingredients:["100 g un"],steps:["Karıştır."]};
 assert.deepEqual(translationIssues(ru,{title:"Analı Kızlı — турецкое блюдо",ingredients:["100 г муки"],steps:["Смешайте."]},"ru"),[]);
 assert.match(translationIssues(ru,{title:"Analı Kızlı",ingredients:["100 г муки"],steps:["Смешайте."]},"ru").join(),/title is not in ru script/);
});

test("read-only stored failure audit checks real candidates, skips published and changed recipes",async()=>{
 const {auditStoredFailures}=await import("./card-qa-recheck.mjs");
 const {semanticRevision}=await import("./standard-recipe-card.mjs");
 const r={...raw(),standardCardLanguages:{}},rev=semanticRevision(r),candidate={title:"Test English",ingredients:["100 g flour"],steps:["Mix."],country:"",category:"",region:""};
 const good={id:r.id,lang:"en",revision:rev,candidate},bad={...good,lang:"de",candidate:{...candidate,ingredients:["100 g flour"]}},changed={...good,lang:"fr",revision:"stale"},missing={...good,lang:"es",candidate:null};
 const ready={...good,lang:"pt",status:"ready"};
 const archive={failures:[{...good,candidate:{...candidate,ingredients:["100 g bad"]}},bad,changed,missing,ready]};
 const before=JSON.stringify([r,archive]);
 const report=auditStoredFailures([r],archive,{jobs:[{...good,status:"failed"},ready]});
 assert.equal(report.pass,1);assert.equal(report.fail,1);assert.equal(report.changed,1);assert.equal(report.noCandidate,1);assert.equal(report.skipped,1);
 assert.equal(JSON.stringify([r,archive]),before);
});

test("explicit archived retry reuses candidate passed by updated validator without API charges or approval",async()=>{
 const t=setup({alwaysFail:true});try{
  const b={ids:["recipe"],languages:["en"]},p=(await t.call("post","/admin/standard-generation/plan",b)).data;
  await t.call("post","/admin/standard-generation/start",{...b,token:p.token,confirm:true});
  const bad=await t.wait();assert.equal(bad.jobs[0].status,"failed");assert.equal(t.paid(),2);
  t.allowBad();
  const pair={pairs:[{id:"recipe",lang:"en"}]};
  const plan=(await t.call("post","/admin/standard-generation/plan",pair)).data;
  assert.equal(plan.count,1);assert.equal(plan.calls,0);assert.equal(plan.estimate,0);
  const start=await t.call("post","/admin/standard-generation/start",{...pair,token:plan.token,confirm:true});assert.equal(start.code,200);
  const ready=await t.wait();assert.equal(ready.jobs[0].status,"ready");assert.equal(ready.jobs[0].reuseCandidate,true);
  assert.equal(t.paid(),2);assert.equal(t.writes(),0);
 }finally{t.cleanup()}
});

test("all seven residual live diagnostics: Şeki and Bozbaş names and corrected Russian mixed-script title",async()=>{
 const {translationIssues,normalizeCulinaryCandidate,culinaryGuidance}=await import("./card-localization-validation.mjs");
 const rows=[
  ["Piti Şeki Usulü","fr","Piti de Şeki","Piti Şeki Usulü için kuzu ve nohut malzemesini lokmalık doğrayın; tuz ve karabiberle hafifçe ovun.","Pour le piti de Şeki, coupez l’agneau et les pois chiches en morceaux de la taille d’une bouchée ; frottez-les légèrement avec du sel et du poivre noir.","100 g de farine"],
  ["Piti Şeki Usulü","pt","Piti à moda de Şeki","Piti Şeki Usulü için kuzu ve nohut malzemesini lokmalık doğrayın; tuz ve karabiberle hafifçe ovun.","Para preparar o Piti à moda de Şeki, corte o cordeiro e o grão-de-bico em pedaços pequenos; esfregue levemente com sal e pimenta-do-reino.","100 g de farinha"],
  ["Bozbaş","en","Bozbaş","Bozbaş için kuzu nohut malzemesini lokmalık doğrayın; tuz ve karabiberle hafifçe ovun.","For Bozbaş, cut the lamb and chickpea ingredients into bite-sized pieces; rub lightly with salt and black pepper.","100 g flour"],
  ["Bozbaş","de","Bozbaş","Bozbaş için kuzu nohut malzemesini lokmalık doğrayın; tuz ve karabiberle hafifçe ovun.","Für Bozbaş das Lamm und die Kichererbsen in mundgerechte Stücke schneiden; leicht mit Salz und schwarzem Pfeffer einreiben.","100 g Mehl"],
  ["Bozbaş","fr","Bozbaş","Bozbaş için kuzu nohut malzemesini lokmalık doğrayın; tuz ve karabiberle hafifçe ovun.","Pour le Bozbaş, coupez l’agneau et les pois chiches en morceaux de la taille d’une bouchée ; frottez-les légèrement avec du sel et du poivre noir.","100 g farine"],
  ["Bozbaş","pt","Bozbaş","Bozbaş için kuzu nohut malzemesini lokmalık doğrayın; tuz ve karabiberle hafifçe ovun.","Para preparar o Bozbaş, corte o cordeiro e o grão-de-bico em pedaços do tamanho de uma mordida; esfregue-os levemente com sal e pimenta-do-reino.","100 g farinha"]
 ];
 for(const [title,lang,target,original,step,ingredient] of rows){
  const src={title,ingredients:["100 g un"],steps:[original]};
  const v={title:target,ingredients:[ingredient],steps:[step]};
  assert.deepEqual(translationIssues(src,v,lang),[],title+" "+lang);
  assert.ok(culinaryGuidance(src,lang).some(g=>g.source===(title==="Bozbaş"?"Bozbaş":"Şeki")));
  assert.match(translationIssues(src,{...v,steps:[step+" Karıştırın."]},lang).join(),/contains Turkish text/);
  assert.match(translationIssues({...src,steps:["Kuzu etini pişirin."]},v,lang).join(),/contains Turkish text/);
 }
 const src={title:"Analı Kızlı",ingredients:["100 g un"],steps:["Karıştır."]};
 const v={title:"Аналı кызлы — суп с крупными и мелкими кёфте",ingredients:["100 г муки"],steps:["Смешайте."]};
 assert.match(translationIssues(src,v,"ru").join(),/title contains Turkish text/);
 const fixed=normalizeCulinaryCandidate(src,v,"ru");
 assert.equal(fixed.title,"Аналы кызлы — суп с крупными и мелкими кёфте");
 assert.equal(v.title,"Аналı кызлы — суп с крупными и мелкими кёфте");
 assert.equal(fixed.steps,v.steps);assert.equal(fixed.ingredients,v.ingredients);
 assert.deepEqual(translationIssues(src,fixed,"ru"),[]);
 assert.equal(normalizeCulinaryCandidate({...src,title:"Başka yemek"},v,"ru"),v);
 assert.equal(normalizeCulinaryCandidate(src,v,"en"),v);
});

test("real archive audit fixes Russian title without mutation and without weakening validation",async()=>{
 const {auditStoredFailures}=await import("./card-qa-recheck.mjs");
 const {semanticRevision}=await import("./standard-recipe-card.mjs");
 const r={...raw(),title:"Analı Kızlı",standardCardLanguages:{}};
 const candidate={title:"Аналı кызлы — суп с крупными и мелкими кёфте",ingredients:["100 г муки"],steps:["Смешайте."]};
 const archive={failures:[{id:r.id,lang:"ru",revision:semanticRevision(r),candidate}]};
 const before=JSON.stringify(archive);
 const report=auditStoredFailures([r],archive,null);
 assert.equal(report.pass,1);assert.equal(report.fail,0);assert.equal(JSON.stringify(archive),before);
});


test("catalog plan scans beyond 50 recipes, limits actual missing pairs, skips active, hidden, archived and unchanged failures",()=>{
 const rows=Array.from({length:60},(_,i)=>({...raw(),id:String(i),standardCardLanguages:i<50?{en:{version:STANDARD_CARD_VERSION}}:{}}));
 rows[51].publishEnabled=false;rows[52].archived=true;rows[53].image="";
 const fail={id:"54",lang:"en",revision:semanticRevision(rows[54])};
 const plan=planMissingCatalog(rows,["en"],r=>r.image,[],[fail]);
 assert.equal(plan.skipped,50);assert.equal(plan.blocked,1);assert.equal(plan.failedSkipped,1);
 assert.deepEqual(plan.tasks.map(t=>t.id),["50","55","56","57","58","59"]);
 assert.equal(plan.remaining,0);
 const many=Array.from({length:601},(_,i)=>({...raw(),id:String(i),standardCardLanguages:{}}));
 const large=planMissingCatalog(many,["tr"],r=>r.image);
 assert.equal(large.tasks.length,500);assert.equal(large.remaining,101);assert.equal(large.calls,0);
 assert.ok(large.estimate<=1.50);assert.throws(()=>planMissingCatalog(many,["tr","tr"],r=>r.image));
 const paid=planMissingCatalog(many,["en","de","fr","zh"],r=>r.image);
 assert.ok(paid.tasks.length<=500);assert.equal(paid.tasks.length+paid.remaining,2404);assert.ok(paid.initialEstimate<=1.5);
});

test("bulk generation requires explicit confirmation, protects drafts, approves then replans remaining catalog",async()=>{
 const recipes=Array.from({length:53},(_,i)=>({...raw(),id:String(i),standardCardLanguages:i<51?{tr:{version:STANDARD_CARD_VERSION}}:{}}));
 const t=setup({initialRecipes:recipes});try{
  const base="/admin/standard-generation",b={bulk:true,languages:["tr"]};
  const p=(await t.call("post",base+"/plan",b)).data;
  assert.equal(p.count,2);assert.equal(p.skipped,51);assert.equal(p.calls,0);assert.equal(t.writes(),0);
  assert.equal((await t.call("post",base+"/plan",{...b,ids:["51"]})).code,409);
  assert.equal((await t.call("post",base+"/start",{...b,token:p.token})).code,409);
  assert.equal((await t.call("post",base+"/start",{...b,token:p.token,confirm:true})).code,200);
  const batch=await t.wait();assert.deepEqual(batch.bulkLanguages,["tr"]);assert.deepEqual(batch.jobs.map(j=>j.id),["51","52"]);
  assert.equal(t.writes(),0);assert.equal(t.paid(),0);
  assert.equal((await t.call("post",base+"/start",{...b,token:p.token,confirm:true})).code,409);
  assert.equal((await t.call("post",base+"/approve",{batchId:batch.id,confirm:true})).data.published,2);
  assert.equal((await t.call("post",base+"/plan",b)).data.count,0);
 }finally{t.cleanup()}
});

test("bulk workflow keeps previously failed pairs out of automatic subsequent production",async()=>{
 const t=setup({alwaysFail:true});try{
  const base="/admin/standard-generation",b={bulk:true,languages:["en"]};
  const p=(await t.call("post",base+"/plan",b)).data;
  await t.call("post",base+"/start",{...b,token:p.token,confirm:true});await t.wait();
  const calls=t.paid(),next=(await t.call("post",base+"/plan",b)).data;
  assert.equal(next.count,0);assert.equal(next.failedSkipped,1);assert.equal(t.paid(),calls);
 }finally{t.cleanup()}
});

test("admin catalog flow is independent of visible recipe cache and offers explicit next batch",()=>{
 const html=fs.readFileSync(new URL("./admin.html",import.meta.url),"utf8");
 assert.match(html,/id="bulkStandardGenerate"[^>]+startStandardGeneration\(\[\],selectedRecipeCardLanguages\(\),true\)/);
 assert.match(html,/bulk\?\{bulk:true,languages\}:\{ids,languages\}/);
 assert.match(html,/next\.disabled=active\|\|!!ready\|\|batch\.status!=="finished"\|\|!batch\.remaining/);
});
