import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {buildStandardCard,STANDARD_CARD_CSS,CARD_LABELS,fullRevision,semanticRevision} from "./standard-recipe-card.mjs";
const raw={title:"Test",servings:4,prepTimeText:"10 dk",cookTimeText:"25 dk",passiveTimeText:"2 saat",difficulty:"Orta",sourceUrl:"https://example.org/recipe"};
const render=(r,lang)=>buildStandardCard({raw:r,localized:{title:"Test",ingredients:["100 g test"],steps:["Test"]},lang,photo:"/photo.jpg",assetBase:"https://api.example.com"});
test("four fixed columns, localized difficulty, resting preserved and no data fabricated",()=>{
 assert.match(STANDARD_CARD_CSS,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
 for(const lang of Object.keys(CARD_LABELS)){
  const html=render(raw,lang);
  assert.equal((html.match(/class="nk-std-stat"/g)||[]).length,4);
  assert.doesNotMatch(html,/undefined/);
  assert.match(html,/example\.org\/recipe/);
 }
 assert.match(render(raw,"tr"),/<small>Zorluk<\/small><strong>Orta<\/strong>/);
 assert.match(render(raw,"tr"),/Dinlenme: 2 saat/);
 assert.match(render(raw,"en"),/<small>Difficulty<\/small><strong>Medium<\/strong>/);
 assert.match(render({...raw,difficulty:""},"en"),/<small>Difficulty<\/small><strong>—<\/strong>/);
 assert.doesNotMatch(render({...raw,sourceUrl:"https://niliskitchen.com/recipe"},"tr"),/<div class="nk-std-source">/);
 assert.equal(semanticRevision(raw),semanticRevision({...raw,difficulty:"Zor"}));
 assert.notEqual(fullRevision(raw,"/a"),fullRevision({...raw,difficulty:"Zor"},"/a"));
});
const loadHelpers=path=>{
 const text=readFileSync(path,"utf8"),start=text.indexOf("const nkViewerLabels="),end=text.indexOf("async function openRecipe(",start);
 assert.ok(start>=0&&end>start);
 return text.slice(start,end);
};
for(const file of ["app.js","world-cuisines.js"])test(file+" favorite works, existing server list and external source only",async()=>{
 const storage=new Map([["creatorEmail","test@example.com"]]);let button,click,posts=0,logins=0,data=[];
 const nav={querySelector:()=>button||null,append:b=>{button=b}};
 const ctx=vm.createContext({URL,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},document:{createElement:()=>({style:{setProperty(){}},setAttribute(k,v){this[k]=v},addEventListener(k,fn){click=fn}})},alert:()=>assert.fail("unexpected error"),fetch:async(url,options)=>{
  if(options?.method==="POST"){posts++;const body=JSON.parse(options.body);data=data.length?[]:[body.recipe]}
  return {ok:true,json:async()=>({success:true,favorites:data})};
 }});
 vm.runInContext(loadHelpers(file),ctx);
 const mount=vm.runInContext("nkMountViewerFavorite",ctx),source=vm.runInContext("nkRecipeSourceMarkup",ctx);
 const root={querySelector:()=>nav};
 mount(root,{id:"recipe1"},"https://api.example.com","tr",()=>true,()=>logins++);
 await new Promise(r=>setImmediate(r));
 assert.equal(button.textContent,"♡");
 await click();assert.equal(button.textContent,"♥");assert.equal(posts,1);
 await click();assert.equal(button.textContent,"♡");assert.equal(posts,2);
 mount(root,{id:"recipe1"},"https://api.example.com","tr",()=>true,()=>logins++);
 assert.equal(posts,2);
 assert.equal(source({source:"nili_creator",sourceUrl:"https://example.com"},"tr",String),"");
 assert.match(source({source:"themealdb",sourceUrl:"https://example.com/recipe"},"tr",String),/https:\/\/example\.com\/recipe/);
 assert.doesNotMatch(source({source:"themealdb",sourceUrl:"javascript:alert(1)"},"tr",String),/javascript:/);
 storage.delete("creatorEmail");await click();assert.equal(logins,1);
});
test("provider URLs safe and preserved rather than blanked",()=>{
 const s=readFileSync("server.js","utf8"), start=s.indexOf("function safeRecipeSourceUrl("),end=s.indexOf("function sanitizeRecipeForApp(",start),context=vm.createContext({URL});
 vm.runInContext(s.slice(start,end),context);
 const safe=vm.runInContext("safeRecipeSourceUrl",context);
 assert.equal(safe("https://example.com/recipe?apiKey=secret&x=1"),"https://example.com/recipe?x=1");
 assert.equal(safe("javascript:alert(1)"),"");
 assert.equal(safe("https://user:pass@example.com"),"");
 assert.match(s,/sourceUrl:safeRecipeSourceUrl\(recipe.sourceUrl\)/);
});

test("optional serving and technical data only when recorded; no invented calories",()=>{
 const r={...raw,servingSuggestion:"Cacık ve pirinç pilavıyla servis edin.",allergens:"Süt",temperatureText:"180 °C",totalTime:"35 dk"};
 const html=render(r,"tr");
 assert.match(html,/Servis önerisi/);
 assert.match(html,/Cacık ve pirinç pilavıyla servis edin/);
 assert.match(html,/class="nk-std-extra"/);
 assert.match(html,/Süt/);
 assert.doesNotMatch(html,/180 °C/); assert.doesNotMatch(html,/Toplam süre/);
 assert.doesNotMatch(html,/Kalori \/ porsiyon/);
 assert.match(render({...r,caloriesPerServing:260},"tr"),/260 kcal/);
 assert.doesNotMatch(render(raw,"tr"),/class="nk-std-extra"/);
 assert.match(render(r,"en"),/Original record \(TR\)/);
 assert.doesNotMatch(render(r,"en"),/Cacık ve pirinç pilavıyla/);
 assert.match(render({...r,localizations:{en:{servingSuggestionSource:r.servingSuggestion,servingSuggestion:"Serve with rice and cacik."}}},"en"),/Serve with rice and cacik/);
});
