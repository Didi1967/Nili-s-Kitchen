import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {sampleContentQuality,hasNamedIngredients} from "./ebook-sample-quality.mjs";
import {canonicalCountryCode,canonicalCountryName} from "./ebook-country.mjs";
test("sample rejects placeholders and quantity-only ingredient records",()=>{
 assert.equal(hasNamedIngredients(["2 cups base liquid","2 tbsp sweetener","1 cup main ingredient"]),false);
 assert.equal(hasNamedIngredients(["400 g","1 medium","3 cloves"]),false);
 assert.equal(hasNamedIngredients(["400 g tomatoes","1 medium onion","3 cloves garlic"]),true);
 assert.equal(sampleContentQuality({ingredients:["400 g tomatoes","1 medium onion","3 cloves garlic"],steps:["Chop onions","Combine ingredients","Cook"]}),false);
});
test("country geography is deduplicated by canonical ISO, not different country strings",()=>{
 for(const country of ["Turkey","Türkiye","Turkish cuisine"])assert.equal(canonicalCountryCode({country}),"tr");
 assert.equal(canonicalCountryCode({country:"French cuisine"}),"fr");
 assert.equal(canonicalCountryCode({country:"Brazil / South America"}),"br");
 assert.equal(canonicalCountryName("tr","en"),"Türkiye");
});
test("static preview uses fixed manifest, 62 page images and existing next and previous controls",()=>{
 const js=fs.readFileSync(new URL("./ebook-builder.js",import.meta.url),"utf8");
 assert.match(js,/fetch\("\/ebook-sample\/manifest.json"/);assert.match(js,/m\.pageCount!==62/);assert.match(js,/page\.type==="sample"/);assert.match(js,/previousPage/);assert.match(js,/nextPage/);assert.doesNotMatch(js,/window\.open\(url\.href/);
});
