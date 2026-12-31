import test from "node:test";
import assert from "node:assert/strict";
import {buildStandardCard,CARD_LABELS,STANDARD_CARD_CSS} from "./standard-recipe-card.mjs";
test("all 10 languages use shared intrinsic quantity column, stable instruction grid and indentation",()=>{
 assert.match(STANDARD_CARD_CSS,/\.nk-std-method li\{display:grid;grid-template-columns:minmax\(0,clamp\(2\.5rem,8cqw,3\.5rem\)\) minmax\(0,1fr\);column-gap:clamp\(8px,1\.2cqw,12px\)/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-ingredients ul\{display:table;width:100%;table-layout:auto/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-ingredients li\{display:table-row\}/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-ingredients li>\.nk-std-amount\{[^}]*white-space:nowrap;overflow-wrap:normal;word-break:normal/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-ingredients li>span:last-child\{width:99%;white-space:normal/);
 for(const lang of Object.keys(CARD_LABELS)){
  const html=buildStandardCard({raw:{title:"Test",servings:"4"},localized:{title:"Test",ingredients:["1 çay bardağı sıcak su","4 yemek kaşığı zeytinyağı","Tuz, karabiber, pul biber","domates dilimi ve yeşil biber"],steps:["Karıştırın.","Pişirin."]},lang,photo:"/photo.jpg",assetBase:"https://example.com",countryLabel:"Test"});
  assert.match(html,/<li><span class="nk-std-amount">1<\/span><span>çay bardağı sıcak su<\/span><\/li>/);
  assert.match(html,/<li><span class="nk-std-amount" aria-hidden="true"><\/span><span>Tuz, karabiber, pul biber<\/span><\/li>/);
  assert.match(html,/<li><span class="nk-std-amount" aria-hidden="true"><\/span><span>domates dilimi ve yeşil biber<\/span><\/li>/);
  assert.match(html,/<li><span class="nk-std-num">01<\/span><span>Karıştırın\.<\/span><\/li>/);
  assert.match(html,new RegExp('dir="'+(lang==="ar"?"rtl":"ltr")+'"'));
 }
});

test("Biryani long quantity stays in a single intrinsic cell; long names stay available",()=>{
 const r={title:"Biryani"},localized={title:"Biryani",ingredients:["1 ½ cups rice","2 yemek kaşığı zeytinyağı","200 g boneless chicken, finely chopped","Salt to taste"],steps:["Mix thoroughly."]};
 const html=buildStandardCard({raw:r,localized,lang:"en",photo:"/food.jpg",assetBase:"https://example.com"});
 assert.match(html,/<span class="nk-std-amount">1 ½ cups<\/span><span>rice<\/span>/);
 assert.match(html,/<span class="nk-std-amount">200 g<\/span><span>boneless chicken, finely chopped<\/span>/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-ingredients\{min-width:0;overflow-x:auto\}/);
 assert.match(STANDARD_CARD_CSS,/padding-inline-end:clamp\(8px,1\.2cqw,12px\);white-space:nowrap/);
});
