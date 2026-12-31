import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {mountStandardCardPilotReview} from "./standard-card-pilot-review.mjs";
import {sourceText,CARD_LABELS,mountStandardCardRoutes,STANDARD_CARD_VERSION} from "./standard-recipe-card.mjs";
function setup(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-activate-"));
 let recipes=Array.from({length:10},(_,i)=>({id:"r"+i,importRecipeId:"NK-"+String(i+1).padStart(6,"0"),status:"approved",title:"Test "+i,adminIngredientsTr:"100 g un",adminInstructionsTr:"1. Karıştır.",image:"/photo.jpg",recipeCardUrls:{tr:"/legacy.webp"}}));
 const results=recipes.flatMap(r=>Object.keys(CARD_LABELS).map(lang=>({id:r.importRecipeId,lang,status:"ready",filename:"numbering-"+r.importRecipeId+"-"+lang+".html"})));
 fs.writeFileSync(path.join(dir,"report.json"),JSON.stringify({planned:100,success:100,results}));
 for(const row of results){
  const raw=recipes.find(r=>r.importRecipeId===row.id),source=sourceText(raw);
  fs.writeFileSync(path.join(dir,row.filename.replace(".html",".json")),JSON.stringify({source,translation:{...source,title:"Translation "+row.lang,country:"Country",category:"Category",region:"Region"}}));
 }
 const routes=new Map(),auth=()=>{},app={get:(p,...f)=>routes.set("get"+p,f),post:(p,...f)=>routes.set("post"+p,f)};
 let writes=0,paid=0;
 const opts={readRecipes:()=>recipes,writeRecipes:r=>{writes++;recipes=r},mapRecipe:r=>r,resolvePhoto:r=>r.image,resolveFlag:()=>({flag:"",label:"Country"}),assetBase:"https://api.niliskitchen.com",validate:()=>[]};
 mountStandardCardPilotReview(app,{...opts,requireAdmin:auth,dir});
 mountStandardCardRoutes(app,{...opts,localize:()=>{paid++;throw Error("Paid provider must not run")},recipeSteps:r=>r.steps,provider:()=>"openai"});
 const call=async(method,p,req={})=>{
  const f=routes.get(method+p);if(p.startsWith("/admin/standard-card-pilot"))assert.equal(f[0],auth);
  const res={code:200,set(){return this},status(n){this.code=n;return this},json(data){this.data=data;return this}};
  await f.at(-1)({query:{},params:{},body:{},...req},res);return res;
 };
 return {dir,call,recipes:()=>recipes,writes:()=>writes,paid:()=>paid,results,cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
const preflight=t=>t.call("get","/admin/standard-card-pilot/activation");
const activate=(t,token)=>t.call("post","/admin/standard-card-pilot/activate",{body:{token,confirmCount:100}});
test("activation is authenticated, all 100 collected atomically, reuses saved translation without paid calls",async()=>{
 const t=setup();try{
  let p=await preflight(t);assert.equal(p.data.ready,100);assert.equal(p.data.active,0);assert.equal(t.writes(),0);
  assert.equal((await activate(t,"invalid")).code,409);assert.equal(t.writes(),0);
  let a=await activate(t,p.data.token);assert.equal(a.code,200);assert.equal(a.data.newlyActivated,100);assert.equal(t.writes(),1);
  for(const recipe of t.recipes()){
   assert.equal(recipe.recipeCardUrls.tr,"/legacy.webp");
   for(const lang of Object.keys(CARD_LABELS)){
    assert.equal(recipe.standardCardLanguages[lang].version,STANDARD_CARD_VERSION);
    const card=await t.call("get","/public-standard-card/:id",{params:{id:recipe.id},query:{lang}});
    assert.equal(card.code,200);assert.ok(card.data.html.includes("Translation "+lang));
   }
  }
  assert.equal(t.paid(),0);
  p=await preflight(t);assert.equal(p.data.active,100);a=await activate(t,p.data.token);assert.equal(a.data.newlyActivated,0);assert.equal(t.writes(),1);
  t.recipes()[0].difficulty="Orta";
  let card=await t.call("get","/public-standard-card/:id",{params:{id:"r0"},query:{lang:"tr"}});assert.equal(card.code,200);assert.ok(card.data.html.includes("Orta"));
  t.recipes()[0].adminInstructionsTr="Updated source";
  card=await t.call("get","/public-standard-card/:id",{params:{id:"r0"},query:{lang:"tr"}});assert.equal(card.code,409);assert.equal(t.paid(),0);
 }finally{t.cleanup()}
});
test("no partial activation when one source changed, one file missing or one recipe hidden",async()=>{
 const t=setup();try{
  let p=await preflight(t);t.recipes()[0].adminIngredientsTr="changed";
  assert.equal((await activate(t,p.data.token)).code,409);assert.equal(t.writes(),0);
  p=await preflight(t);assert.equal(p.data.ready,90);assert.equal(p.data.errors.length,10);assert.equal(p.data.token,null);
  t.recipes()[0].adminIngredientsTr="100 g un";t.recipes()[1].publishEnabled=false;
  p=await preflight(t);assert.equal(p.data.ready,90);t.recipes()[1].publishEnabled=true;
  fs.unlinkSync(path.join(t.dir,t.results[0].filename.replace(".html",".json")));
  p=await preflight(t);assert.equal(p.data.ready,99);assert.equal(p.data.token,null);assert.equal(t.writes(),0);assert.equal(t.paid(),0);
 }finally{t.cleanup()}
});
test("tampered stored pilot translation rejected without invoking a provider",async()=>{
 const t=setup();try{const p=await preflight(t);await activate(t,p.data.token);t.recipes()[0].standardCardLanguages.en.pilotTranslation.title="tampered";
 const card=await t.call("get","/public-standard-card/:id",{params:{id:"r0"},query:{lang:"en"}});assert.equal(card.code,409);assert.equal(t.paid(),0);
 }finally{t.cleanup()}
});
