import test from "node:test";
import assert from "node:assert/strict";
import {STANDARD_CARD_CSS} from "./standard-recipe-card.mjs";
test("Nunito is consistently used; 12% smaller main text without resizing photo or controls",()=>{
 assert.match(STANDARD_CARD_CSS,/family=Nunito:wght@400;500;600;700/);
 const families=[...STANDARD_CARD_CSS.matchAll(/font-family:([^;!}]+)/g)].map(m=>m[1]);
 assert.ok(families.length>=5);
 assert.ok(families.every(f=>f.startsWith("Nunito,")));
 assert.match(STANDARD_CARD_CSS,/\.nk-std-card li\{font-size:13\.2px\}/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-card h2\{font-size:20\.24px\}/);
 assert.match(STANDARD_CARD_CSS,/font-size:clamp\(13\.2px,2\.024cqw,15\.84px\)/);
 assert.match(STANDARD_CARD_CSS,/height:clamp\(170px,40dvh,350px\)/);
 assert.match(STANDARD_CARD_CSS,/font-size:25px/);
});

test("all serving, prep, cooking and resting SVG icons use brand orange, not their value text",()=>{
 assert.match(STANDARD_CARD_CSS,/\.nk-std-stat svg\{[^}]*color:var\(--nk-orange\)/);
 assert.match(STANDARD_CARD_CSS,/\.nk-std-stat strong\{[^}]*color:var\(--nk-green\)/);
});
