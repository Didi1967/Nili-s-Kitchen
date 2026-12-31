import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const server=fs.readFileSync("server.js","utf8"),app=fs.readFileSync("app.js","utf8"),world=fs.readFileSync("world-cuisines.js","utf8"),archive=fs.readFileSync("nili-archive.js","utf8");
const part=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)+a.length));
const sc=vm.createContext({fs:{existsSync:()=>true},path:{join:(...x)=>x.join("/")},__dirname:"/"});
vm.runInContext(part(server,"const standardFlagRules =","function standardCardPhoto("),sc);
const country=vm.runInContext("publicCountryFields",sc),origin=vm.runInContext("standardCardOrigin",sc),name=vm.runInContext("canonicalCountryName",sc);
test("same country code and label for list and standard card in all ten languages",()=>{
 for(const lang of ["tr","en","de","fr","es","pt","ru","ar","ja","zh"]){
  for(const raw of [{country:"Türkiye"},{country:"Turkey"},{country:"Turkish"},{country:"ABD"},{country:"Fransa"},{country:"Kazakistan"},{country:"Greece"},{country:"",countryCode:"BR"}]){
   const list=country(raw,lang),card=origin(raw,{country:"different translated name"},lang);
   assert.ok(list._countryCode,JSON.stringify(raw));assert.equal(list._countryLabel,card.label);assert.equal(list._countryLabelLang,lang);assert.equal(list.country,card.label);
  }
 }
 assert.equal(name("tr","en"),"Türkiye");assert.equal(country({country:"Turkey"},"en").country,"Türkiye");
 assert.equal(country({country:"Unspecified"},"en")._countryLabel,"");
});
test("priority menus and country badge use the exact same names in all 10 languages",()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part(app,"const worldCuisineLabels = {","const worldCategories"),ctx);
 const front=vm.runInContext("worldCuisineLabels",ctx);
 const w=vm.createContext({});
 vm.runInContext(part(world,"const copy={","const sidebarCopy="),w);
 const wc=vm.runInContext("copy",w);
 const codes=["tr","it","mx","in","cn","jp","fr","gr","us","th"];
 for(const lang of Object.keys(front)) for(let i=0;i<codes.length;i++){
  assert.equal(front[lang][i],name(codes[i],lang),lang+" "+codes[i]);
  assert.equal(wc[lang].countries[i],name(codes[i],lang),lang+" "+codes[i]);
 }
});
test("all public card viewers consume language-bound server country field; archive filters keep IDs",()=>{
 assert.match(app,/recipe\?\._countryLabelLang===currentLang/);
 assert.match(world,/recipe\?\._countryLabelLang===lang&&recipe\._countryLabel/);
 assert.match(archive,/recipe\._countryLabelLang===lang&&recipe\._countryLabel/);
 assert.match(server,/\.\.\.publicCountryFields\(recipe,lang\)/);
 assert.match(server,/\.\.\.publicCountryFields\(recipes\[index\]\|\|row,lang\)/);
 assert.match(archive,/data\.filters\.cuisineLabels\|\|\{\}/);
 assert.match(archive,/value="\$\{esc\(item\)\}"/);
});
