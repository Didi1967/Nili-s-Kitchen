import test from "node:test";
import assert from "node:assert/strict";
import {buildStandardCard,CARD_LABELS,STANDARD_CARD_CSS} from "./standard-recipe-card.mjs";
test("all 10 languages share amount and step grid; amountless rows preserve indentation",()=>{
 assert.match(STANDARD_CARD_CSS,/\.nk-std-ingredients li,\.nk-std-method li\{display:grid;grid-template-columns:minmax\(0,clamp\(2\.5rem,8cqw,3\.5rem\)\) minmax\(0,1fr\);column-gap:clamp\(8px,1\.2cqw,12px\)/);
 for(const lang of Object.keys(CARD_LABELS)){
  const html=buildStandardCard({raw:{title:"Test",servings:"4"},localized:{title:"Test",ingredients:["1 çay bardağı sıcak su","4 yemek kaşığı zeytinyağı","Tuz, karabiber, pul biber","domates dilimi ve yeşil biber"],steps:["Karıştırın.","Pişirin."]},lang,photo:"/photo.jpg",assetBase:"https://example.com",countryLabel:"Test"});
  assert.match(html,/<li><span class="nk-std-amount">1<\/span><span>çay bardağı sıcak su<\/span><\/li>/);
  assert.match(html,/<li><span class="nk-std-amount" aria-hidden="true"><\/span><span>Tuz, karabiber, pul biber<\/span><\/li>/);
  assert.match(html,/<li><span class="nk-std-amount" aria-hidden="true"><\/span><span>domates dilimi ve yeşil biber<\/span><\/li>/);
  assert.match(html,/<li><span class="nk-std-num">01<\/span><span>Karıştırın\.<\/span><\/li>/);
  assert.match(html,new RegExp('dir="'+(lang==="ar"?"rtl":"ltr")+'"'));
 }
});
