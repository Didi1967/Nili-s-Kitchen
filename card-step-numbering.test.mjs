import test from "node:test";
import assert from "node:assert/strict";
import {sourceText} from "./standard-recipe-card.mjs";
import {recipeSteps,splitInstructionText,validateCardLocalization,cachedTranslationValid} from "./card-localization-validation.mjs";

const steps=Array.from({length:12},(_,i)=>"Mix and prepare part "+(i+1)+".");
for(const sep of ["\n"," ","\\n"])test("multidigit numbering and meaningful numbers, separator "+JSON.stringify(sep),()=>{
 const instructions=steps.map((s,i)=>(i+1)+". "+s).join(sep);
 assert.deepEqual(sourceText({title:"Test",ingredients:["water"],instructions}).steps,steps);
 assert.deepEqual(recipeSteps({instructions}),steps);
});
test("numbered lines retain embedded numeric text",()=>assert.deepEqual(splitInstructionText("1. Set dial 2. Mix thoroughly.\n2. Bake."),["Set dial 2. Mix thoroughly.","Bake."]));
test("inline and three digit markers",()=>assert.deepEqual(splitInstructionText("99. Mix. 100. Serve. 101. Cool."),["Mix.","Serve.","Cool."]));
test("unnumbered measurements and decimals",()=>assert.deepEqual(splitInstructionText("Use 1–2 cm pieces.\nBake at 190°C for 10 min.\nAdd 2.5 g salt."),["Use 1–2 cm pieces.","Bake at 190°C for 10 min.","Add 2.5 g salt."]));
test("localized validation accepts ten real steps",()=>{
 const src={title:"Test",ingredients:["100 g water"],instructions:Array.from({length:10},(_,i)=>(i+1)+". Mix.").join(" ")};
 assert.doesNotThrow(()=>validateCardLocalization({source:src,localizedRecipe:{title:"Вода",_localizedLang:"ru",_detailsLocalized:true},targetLang:"ru",localizedIngredients:["100 г воды"],localizedSteps:Array(10).fill("Смешайте.")}));
});
test("legacy numeric-only cache with extra step is invalidated",()=>{
 const src={title:"Test",ingredients:["100 g water"],instructions:Array.from({length:10},(_,i)=>(i+1)+". Mix.").join(" ")};
 const cached={title:"Water",_localizedLang:"en",_detailsLocalized:true,ingredients:[{original:"100 g water"}],analyzedInstructions:[{steps:[...Array.from({length:9},()=>({step:"Mix."})),{step:"1"},{step:"Mix."}]}]};
 assert.equal(cachedTranslationValid(src,cached,"en"),false);
});
