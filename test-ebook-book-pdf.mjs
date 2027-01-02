import test from "node:test";
import assert from "node:assert/strict";
import {validateBookPdfInput,buildBookSheets,BOOK_PDF_LANGUAGES} from "./ebook-book-pdf.mjs";
const recipe=i=>({id:"fixture-"+i,title:"Recipe "+i,originalTitle:"Recipe "+i,country:"France",category:"Main course",ingredients:["Onion – 1","Salt – 2 g"],steps:["Prepare ingredients.","Cook thoroughly."],_localizedLang:"en",_detailsLocalized:true,photoPath:"/fixture.jpg",premiumMeta:{sources:["https://example.invalid/one","https://example.invalid/two"]}});
const all=Array.from({length:50},(_,i)=>recipe(i)),assets={logo:"file:///tmp/logo.png",photos:all.map((_,i)=>"file:///tmp/photo-"+i+".jpg")},book={lang:"en",title:"Recipes from Around the World"};
test("50 unique verified recipes; covers, 9 TOC pages, 50 recipe pages and closing",()=>{
 validateBookPdfInput(book,all);
 const pages=buildBookSheets(book,all,assets);
 assert.equal(pages.length,62);assert.equal(pages.filter(p=>p.includes('class="sheet recipe-sheet"')).length,50);
 assert.match(pages[1],/Page 11/);assert.match(pages[10],/11 · niliskitchen/);assert.match(pages[59],/60 · niliskitchen/);
 assert.match(pages[10],/Cook thoroughly/);assert.match(pages[10],/https:\/\/example.invalid\/two/);assert.doesNotMatch(pages[10],/local.invalid\/dish/);
});
test("optional names and notes independently add dedication and shift page references",()=>{
 for(const b of [{...book,recipient:"Ad Soyad"},{...book,message:"Only note"},{...book,recipient:"Ad Soyad",message:"<script>never</script>"}]){
  const pages=buildBookSheets(b,all,assets);assert.equal(pages.length,63);assert.match(pages[1],/class="dedication"/);assert.match(pages[2],/Page 12/);assert.doesNotMatch(pages[1],/<script>/);
 }
});
test("incomplete, duplicate, unsupported language or missing image rejects full PDF",()=>{
 assert.deepEqual(BOOK_PDF_LANGUAGES,["en","tr"]);
 for(const a of [[all[0],all[0]],[{...all[0],photoPath:""}],[{...all[0],steps:[]}],[{...all[0],_localizedLang:"fr"}]])assert.throws(()=>validateBookPdfInput(book,a));
 assert.throws(()=>validateBookPdfInput({...book,lang:"fr"},all));
});

test("PDF flags are actual image assets and original logo is on every recipe top right",()=>{
 const r={...all[0],countryCode:"TR",country:"Türkiye"},p=buildBookSheets(book,[r],{logo:assets.logo,photos:[assets.photos[0]],flags:["file:///tmp/tr.svg"]})[2];
 assert.equal((p.match(/class="pdf-flag"/g)||[]).length,2);
 assert.match(p,/class="recipe-top-logo" src="file:\/\/\/tmp\/logo.png"/);
 assert.doesNotMatch(p,/🇹🇷/u);
});
