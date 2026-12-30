import test from "node:test";
import assert from "node:assert/strict";
import {STANDARD_CARD_CSS,buildStandardCard,CARD_LABELS} from "./standard-recipe-card.mjs";
test("taller standard-card picture across all screen sizes, scroll/footer unchanged",()=>{
 assert.match(STANDARD_CARD_CSS,/height:clamp\(160px,40dvh,410px\)/);
 assert.match(STANDARD_CARD_CSS,/@media\(max-width:580px\).*height:clamp\(150px,35dvh,305px\)/);
 assert.match(STANDARD_CARD_CSS,/@media\(max-height:560px\).*height:clamp\(88px,24dvh,155px\)/);
 assert.match(STANDARD_CARD_CSS,/height:auto;aspect-ratio:1.65;max-height:none/);
 assert.match(STANDARD_CARD_CSS,/object-fit:cover;object-position:center/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-scroll\{flex:1 1 0;min-height:0;overflow:auto/);
 for(const lang of Object.keys(CARD_LABELS)){
  const html=buildStandardCard({raw:{title:"Test"},localized:{title:"Test",ingredients:["1 g un"],steps:["Mix"]},lang,photo:"/photo.jpg",assetBase:"https://example.com",countryLabel:"Test"});
  assert.match(html,/<img class="nk-std-food" src="https:\/\/example.com\/photo.jpg"/);
 }
});
