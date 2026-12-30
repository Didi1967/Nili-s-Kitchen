import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {mountStandardCardPilotReview} from "./standard-card-pilot-review.mjs";
import {sourceText,CARD_LABELS} from "./standard-recipe-card.mjs";
test("authenticated read-only pilot list and renderer, no source drift or arbitrary files",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-pilot-review-"));
 try{
  const recipes=Array.from({length:10},(_,i)=>({id:"r"+i,importRecipeId:"NK-"+String(i+1).padStart(6,"0"),status:"approved",title:"Test "+i,adminIngredientsTr:"100 g un",adminInstructionsTr:"1. Karıştır.",image:"/photo.jpg"}));
  const results=recipes.flatMap(r=>Object.keys(CARD_LABELS).map(lang=>({id:r.importRecipeId,lang,status:"ready",filename:"numbering-"+r.importRecipeId+"-"+lang+".html"})));
  fs.writeFileSync(path.join(dir,"report.json"),JSON.stringify({planned:100,success:100,results,estimatedUsd:0.03}));
  const raw=recipes[0],source=sourceText(raw),translation={...source,title:"Translated",country:"Türkiye",category:"Test",region:""};
  fs.writeFileSync(path.join(dir,"numbering-NK-000001-en.json"),JSON.stringify({source,translation}));
  const routes=new Map(),auth=()=>{};
  mountStandardCardPilotReview({get:(url,middleware,handler)=>{assert.equal(middleware,auth);routes.set(url,handler)}},{requireAdmin:auth,dir,readRecipes:()=>recipes,mapRecipe:r=>r,resolvePhoto:r=>r.image,resolveFlag:()=>({flag:"",label:"Türkiye"}),assetBase:"https://api.niliskitchen.com"});
  const call=(url,params={})=>{const r={statusCode:200,set(){return this},status(n){this.statusCode=n;return this},json(v){this.body=v;return this}};routes.get(url)({params},r);return r};
  const list=call("/admin/standard-card-pilot");assert.equal(list.body.count,100);assert.equal(list.body.recipes.length,10);
  const shown=call("/admin/standard-card-pilot/:id/:lang",{id:raw.importRecipeId,lang:"en"});assert.equal(shown.statusCode,200);assert.ok(shown.body.html.includes("Translated"));
  assert.equal(call("/admin/standard-card-pilot/:id/:lang",{id:"../secret",lang:"en"}).statusCode,404);
  raw.adminIngredientsTr="200 g un";assert.equal(call("/admin/standard-card-pilot/:id/:lang",{id:raw.importRecipeId,lang:"en"}).statusCode,409);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
