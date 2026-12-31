import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {translationIssues} from "./card-localization-validation.mjs";
const server=fs.readFileSync("server.js","utf8"),app=fs.readFileSync("app.js","utf8"),world=fs.readFileSync("world-cuisines.js","utf8"),archive=fs.readFileSync("nili-archive.js","utf8");
function harness({provider="openai",answers=[],approved=[]}={}){
 let calls=0;
 const ctx=vm.createContext({Map,Set,Object,Boolean,process:{env:{TRANSLATION_PROVIDER:provider}},console:{log(){}},nkTranslationIssues:translationIssues,
  recipeTranslationCache:new Map(),readApprovedRecipes:()=>approved,standardActive:(raw,lang)=>!!raw.standardCardLanguages?.[lang],checkedPilotTranslation:(raw,lang,record)=>{if(record.stale)throw Error("stale");return record.pilotTranslation;},
  recipeNeedsLocalization:(r,l)=>r.source==="nili_creator"?l!=="tr":l!=="en",isNiliStoredRecipe:r=>r.source==="nili_creator",
  storedRecipeLocalization:(r,l)=>r.localizations?.[l]||null,getTargetLanguageName:l=>l,openai:{chat:{completions:{create:async()=>{calls++;let answer=answers.shift();if(answer instanceof Error)throw answer;return {choices:[{message:{content:JSON.stringify(answer)}}]};}}}}});
 vm.runInContext(server.slice(server.indexOf("const standardFlagRules ="),server.indexOf("function standardCardPhoto(")),ctx);
 vm.runInContext(server.slice(server.indexOf("const PUBLIC_RECIPE_TITLE_FALLBACK"),server.indexOf("async function localizeIngredientArray")),ctx);
 return {featured:vm.runInContext("localizeFeaturedTitles",ctx),calls:()=>calls};
}
const recipe=(title,id="1",source="nili_creator")=>({title,id:"nili-"+id,sourceId:id,source});
test("featured titles use selected language and reuse verified titles without a new provider call",async()=>{
 const h=harness({approved:[{id:"1",status:"approved",standardCardLanguages:{en:{pilotTranslation:{title:"Stuffed Eggplant"}}}}],answers:[["Lentil Soup"]]});
 const rows=await h.featured([recipe("Karnıyarık"),recipe("Mercimek çorbası","2")],"en");
 assert.equal(rows[0].title,"Stuffed Eggplant");assert.equal(rows[1].title,"Lentil Soup");assert.equal(rows[1]._titleLocalized,true);assert.equal(rows[1]._detailsLocalized,false);assert.equal(h.calls(),1);
 await h.featured([recipe("Mercimek çorbası","2")],"en");assert.equal(h.calls(),1);
});
test("failed provider and untranslated source cannot appear or poison the title cache",async()=>{
 const h=harness({answers:[new Error("timeout"),["Mercimek çorbası"],["Lentil Soup"]]});
 const input=[recipe("Mercimek çorbası")];
 for(let i=0;i<2;i++){const rows=await h.featured(input,"en");assert.equal(rows[0].title,"Recipe name unavailable");assert.equal(rows[0]._titleLocalized,false);}
 const rows=await h.featured(input,"en");assert.equal(rows[0].title,"Lentil Soup");assert.equal(h.calls(),3);
});
test("native Turkish free, external English titles must be translated for Turkish",async()=>{
 const h=harness({answers:[["Tavuk çorbası"]]});
 const native=await h.featured([recipe("Karnıyarık")],"tr");assert.equal(native[0].title,"Karnıyarık");assert.equal(h.calls(),0);
 const other=await h.featured([recipe("Chicken soup","3","themealdb")],"tr");assert.equal(other[0].title,"Tavuk çorbası");assert.equal(h.calls(),1);
});
test("wrong script is rejected and stale approved title cannot bypass validation",async()=>{
 const h=harness({approved:[{id:"1",status:"approved",standardCardLanguages:{en:{stale:true,pilotTranslation:{title:"Stuffed Eggplant"}}}}],answers:[["茄子"]]});
 const rows=await h.featured([recipe("Karnıyarık")],"en");assert.equal(rows[0]._titleLocalized,false);assert.equal(h.calls(),1);
});
test("mobile uses only current language cache and single title-localized request",async()=>{
 const first=app.indexOf('const MOBILE_NILI_PICKS_CACHE_VERSION'),last=app.indexOf('function getInstructionText',first);
 const cache=new Map(),grid={innerHTML:""},render=[],requests=[];
 const ctx=vm.createContext({Map,Array,JSON,String,Date,AbortController,setTimeout,clearTimeout,currentLang:"en",currentMobileNiliPicks:[],document:{getElementById:()=>grid},window:{innerWidth:400,API_BASE:"https://example.test"},localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)},t:k=>k,console:{warn(){}},renderMobileNiliPicks:rows=>render.push(rows),fetch:async(url,opts)=>{requests.push(JSON.parse(opts.body));return {ok:true,json:async()=>({recipes:[{title:"Stuffed Eggplant",_titleLocalized:true,_localizedLang:"en"}]})}}});
 vm.runInContext(app.slice(first,last),ctx);
 cache.set("nili-mobile-picks-v5-en",JSON.stringify({recipes:[{title:"Karnıyarık",_localizedLang:"tr",_titleLocalized:true}]}));
 await vm.runInContext("loadMobileNiliPicks()",ctx);
 assert.equal(requests.length,1);assert.equal(requests[0].fast,false);assert.equal(requests[0].titlesOnly,true);assert.equal(render.length,1);assert.equal(render[0][0].title,"Stuffed Eggplant");
 assert.ok(!app.slice(first,last).includes("-quick"));
});
test("shared discovery and cache/route language guards remain connected",()=>{
 assert.match(server,/featured && \(fast \|\| req.body.titlesOnly===true\)\s*\? await localizeFeaturedTitles/);
 assert.match(server,/const resolvedTitles=await resolvePublicListTitles/);
 assert.match(server,/app.post\("\/public-recipe-labels"/);
 assert.match(app,/currentLang!==requestLang/);
 assert.match(world,/requestId!==worldLanguageRequest\|\|lang!==requestPayload.lang/);
 assert.match(archive,/recipe._localizedLang===lang/);
 assert.match(app,/saveLang\(lang\);\s*const flagMap/);
 assert.match(world,/localStorage.setItem\("niliLang",lang\)/);
});
