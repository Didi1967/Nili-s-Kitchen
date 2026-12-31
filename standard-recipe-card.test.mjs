import test from "node:test";
import assert from "node:assert/strict";
import {buildStandardCard,sourceText,readyTranslation,semanticRevision,fullRevision,translationRevision,STANDARD_CARD_VERSION,CARD_LABELS,mountStandardCardRoutes} from "./standard-recipe-card.mjs";
const sample=()=>({id:"a",status:"approved",publishEnabled:true,adminTitleTr:"Test yemek",originalTitle:"Test dish",adminIngredientsTr:"300 g un\n2 adet yumurta",adminInstructionsTr:"1. Birleştir.\n2. Pişir.",servings:"4 kişilik",prepTimeText:"25 dk",cookTimeText:"15 dk",passiveTimeText:"2 saat",image:"/photo.jpg",verificationSource:"https://example.com/recipe",recipeCardUrls:{tr:"/legacy-tr.webp",en:"/legacy-en.webp"},recipeCardStatuses:{tr:"approved",en:"approved"}});
const localized=(raw,lang)=>({...raw,_localizedLang:lang,_detailsLocalized:true,title:raw.adminTitleTr,extendedIngredients:sourceText(raw).ingredients,steps:sourceText(raw).steps});
const steps=r=>r.steps;
const validate=()=>[];
test("both ingredients, steps, source and only standard content present",()=>{
 const raw={...sample(),tip:"PRIVATE PREMIUM TIP",allergens:"Süt",storageSuggestion:"PRIVATE STORAGE",cultureOrigin:"PRIVATE CULTURE"};
 const html=buildStandardCard({raw,localized:{...sourceText(raw),category:"Tatlı"},lang:"tr",photo:raw.image,assetBase:"https://api.example.com",flag:"/flags/tr.svg",countryLabel:"Türkiye"});
 for(const t of ["300 g","un","2 adet","yumurta","Birleştir.","Pişir.","2 saat","4 kişi","https://example.com/recipe","Tarifler hayat bulur","nk-std-scroll"])assert.ok(html.includes(t),t);
 assert.ok(!html.includes("PRIVATE")); assert.match(html,/class="nk-std-extra"/); assert.match(html,/Süt/);
 assert.ok(html.includes("https://api.example.com/standard-card-logo.png"));
 assert.ok(!html.includes("undefined"));
});
test("ten languages, right-to-left handling, long content, escaping",()=>{
 for(const lang of Object.keys(CARD_LABELS)){
  const raw={...sample(),originalTitle:"<script>not html</script>",verificationSource:""};
  const ingredients=Array.from({length:40},(_,i)=>"TEXT_ING_"+i+" <b>safe</b>");
  const steps=Array.from({length:30},(_,i)=>"TEXT_STEP_"+i);
  const html=buildStandardCard({raw,localized:{title:"test",ingredients,steps},lang,photo:raw.image,assetBase:"https://api.example.com",countryLabel:"Country"});
  ingredients.forEach(v=>assert.ok(html.includes(v.replace("<b>","&lt;b&gt;").replace("</b>","&lt;/b&gt;"))));
  steps.forEach(v=>assert.ok(html.includes(v)));
  assert.ok(html.includes(lang==="ar"?'dir="rtl"':'dir="ltr"'));
  assert.ok(!html.includes("<script>"));assert.ok(!html.includes('<details class="nk-std-source">'));
 }
});
test("missing or wrong-language translation fails closed",()=>{
 const raw=sample();assert.throws(()=>readyTranslation({raw,localized:{...localized(raw,"en"),_translationUnavailable:true},lang:"en",recipeSteps:steps,validate,provider:"local"}));
 assert.throws(()=>readyTranslation({raw,localized:localized(raw,"tr"),lang:"en",recipeSteps:steps,validate,provider:"local"}));
});
test("photo change doesn't invalidate text revision; ingredient and time updates tracked",()=>{
 const raw=sample(),s=semanticRevision(raw),r=fullRevision(raw,raw.image);
 assert.equal(semanticRevision({...raw,image:"/new.jpg"}),s);assert.notEqual(fullRevision(raw,"/new.jpg"),r);
 assert.notEqual(semanticRevision({...raw,adminIngredientsTr:"400 g un\n2 adet yumurta"}),s);
 assert.notEqual(fullRevision({...raw,cookTimeText:"35 dk"},raw.image),r);
});
function harness(){
 const row=sample(),routes=new Map();let calls=0,writes=0;let broken=false,provider="openai";
 const app={get:(p,h)=>routes.set("GET "+p,h),post:(p,h)=>routes.set("POST "+p,h)};
 mountStandardCardRoutes(app,{readRecipes:()=>[row],writeRecipes:()=>writes++,mapRecipe:r=>r,
 localize:async(r,l)=>{calls++;return {...localized(r,l),_translationUnavailable:broken}},recipeSteps:steps,validate,
 assetBase:"https://api.example.com",resolvePhoto:r=>r.image,resolveFlag:()=>({flag:"/flags/tr.svg",label:"Türkiye"}),provider:()=>provider});
 async function req(method,path,lang="tr",body={}){
  let result,status=200;const res={status:n=>{status=n;return res},set:()=>res,json:x=>{result=x;return res}};
  await routes.get(method+" "+path)({params:{id:"a",lang},query:{lang},body},res);return {status,body:result}
 }
 return {row,req,calls:()=>calls,writes:()=>writes,break:()=>{broken=true},setProvider:v=>{provider=v}};
}
const P="/admin/recipe-card/:id/:lang/standard-preview",A="/admin/recipe-card/:id/:lang/standard-approve",D="/admin/recipe-card/:id/:lang/standard-disable",V="/public-standard-card/:id";
test("new language inactive: zero translation calls, legacy untouched; preview is not publication",async()=>{
 const h=harness();assert.equal((await h.req("GET",V)).status,404);assert.equal(h.calls(),0);
 const p=await h.req("POST",P);assert.equal(p.status,200);assert.equal(h.writes(),0);assert.equal((await h.req("GET",V)).status,404);
 assert.equal((await h.req("POST",A,"tr",{token:p.body.token})).status,200);assert.equal(h.writes(),1);
 assert.equal(h.row.standardCardLanguages.tr.version,STANDARD_CARD_VERSION);
 assert.deepEqual(h.row.recipeCardUrls,{tr:"/legacy-tr.webp",en:"/legacy-en.webp"});
 assert.deepEqual(h.row.recipeCardStatuses,{tr:"approved",en:"approved"});
 assert.equal((await h.req("GET",V,"en")).status,404);
});
test("same language activation observes live photo, ingredient, time updates without new approval",async()=>{
 const h=harness(),p=await h.req("POST",P);await h.req("POST",A,"tr",{token:p.body.token});
 h.row.image="/new-photo.jpg";h.row.adminIngredientsTr="450 g un\n2 adet yumurta";h.row.cookTimeText="40 dk";
 const r=await h.req("GET",V);assert.equal(r.status,200);
 assert.ok(r.body.html.includes("new-photo.jpg"));assert.ok(r.body.html.includes("450 g"));assert.ok(r.body.html.includes("40 dk"));
 assert.equal(h.writes(),1);h.break();assert.equal((await h.req("GET",V)).status,409);
 assert.equal(h.row.recipeCardUrls.tr,"/legacy-tr.webp");
});
test("changed source cannot be approved from stale preview; disable just removes new flag",async()=>{
 const h=harness(),p=await h.req("POST",P);h.row.image="/changed.jpg";
 assert.equal((await h.req("POST",A,"tr",{token:p.body.token})).status,409);assert.equal(h.writes(),0);
 const p2=await h.req("POST",P);assert.equal((await h.req("POST",A,"en",{token:p2.body.token})).status,409);
 assert.equal((await h.req("POST",A,"tr",{token:p2.body.token})).status,200);
 assert.equal((await h.req("POST",D,"tr")).status,200);assert.equal((await h.req("GET",V)).status,404);
 assert.equal(h.row.recipeCardUrls.tr,"/legacy-tr.webp");
});
test("stale stored translation after semantic edit falls back instead of showing stale data",()=>{
 const raw=sample(),loc=localized(raw,"en");
 const old=readyTranslation({raw,localized:loc,lang:"en",recipeSteps:steps,validate,provider:"local"});
 const previous={semanticRevision:semanticRevision(raw)};
 // Re-using the old provider result after changing source content fails validation or freshness.
 raw.standardCardLanguages={en:{...previous,translationRevision:translationRevision(old)}};
 raw.adminIngredientsTr="400 g un\n2 adet yumurta";
 assert.throws(()=>readyTranslation({raw,localized:loc,lang:"en",recipeSteps:steps,validate,provider:"local"}));
});

test("footer is outside reading scroller and full card uses viewport height",()=>{
 const raw=sample();const html=buildStandardCard({raw,localized:sourceText(raw),lang:"tr",photo:raw.image,assetBase:"https://api.example.com",countryLabel:"Türkiye"});
 assert.match(html,/<\/div><\/div><footer class="nk-std-footer">/);
 assert.match(html,/height:calc\(100dvh - var\(--nk-header-offset,60px\)\)/);
 assert.match(html,/\.nk-std-scroll\{flex:1 1 0;min-height:0;overflow:auto/);
});


// Language-specific examples are synthetic regression fixtures, not stored recipe translations.
test("localized amounts retain their digits, fractions and units in the shared column",()=>{
 const examples=[
  [
    "en",
    "2 kg",
    [
      "",
      "2 kg"
    ]
  ],
  [
    "en",
    "1 ½",
    [
      "",
      "1 ½"
    ]
  ],
  [
    "zh",
    "200克",
    [
      "",
      "200克"
    ]
  ],
  [
    "en",
    "1 ½ cups milk",
    [
      "1 ½ cups",
      "milk"
    ]
  ],
  [
    "en",
    "1 1/2 cups milk",
    [
      "1 1/2 cups",
      "milk"
    ]
  ],
  [
    "tr",
    "2 adet yumurta",
    [
      "2 adet",
      "yumurta"
    ]
  ],
  [
    "de",
    "300 g Mehl",
    [
      "300 g",
      "Mehl"
    ]
  ],
  [
    "fr",
    "1 c. à soupe d'huile",
    [
      "1 c. à soupe",
      "d'huile"
    ]
  ],
  [
    "es",
    "2 cucharadas de aceite",
    [
      "2 cucharadas",
      "de aceite"
    ]
  ],
  [
    "pt",
    "1 colher de sopa de azeite",
    [
      "1 colher de sopa",
      "de azeite"
    ]
  ],
  [
    "ru",
    "200 г сыра",
    [
      "200 г",
      "сыра"
    ]
  ],
  [
    "ar",
    "٢٠٠ غ جبن",
    [
      "٢٠٠ غ",
      "جبن"
    ]
  ],
  [
    "ja",
    "チーズ 200g",
    [
      "200g",
      "チーズ"
    ]
  ],
  [
    "zh",
    "200克奶酪",
    [
      "200克",
      "奶酪"
    ]
  ],
  [
    "zh",
    "奶酪200克",
    [
      "200克",
      "奶酪"
    ]
  ],
  [
    "en",
    "salt as needed",
    [
      "",
      "salt as needed"
    ]
  ],
  [
    "en",
    "7-up soda",
    [
      "",
      "7-up soda"
    ]
  ],
  [
    "ja",
    "卵2個",
    [
      "2個",
      "卵"
    ]
  ],
  [
    "en",
    "2–3 tbsp olive oil",
    [
      "2–3 tbsp",
      "olive oil"
    ]
  ],
  [
    "tr",
    "1 yemek kaşığı tuz",
    [
      "1 yemek kaşığı",
      "tuz"
    ]
  ],
  [
    "ar",
    "١٫٥ كوب حليب",
    [
      "١٫٥ كوب",
      "حليب"
    ]
  ],
  [
    "ja",
    "200gチーズ",
    [
      "200g",
      "チーズ"
    ]
  ],
  [
    "ja",
    "醤油 大さじ1",
    [
      "大さじ1",
      "醤油"
    ]
  ],
  [
    "ja",
    "大さじ1 醤油",
    [
      "大さじ1",
      "醤油"
    ]
  ],
  [
    "ja",
    "大さじ12",
    [
      "",
      "大さじ12"
    ]
  ],
  [
    "en",
    "300 g flour",
    [
      "300 g",
      "flour"
    ]
  ]
];
 const escape=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 for(const [lang,original,[amount,name]] of examples){
  const raw=sample();const html=buildStandardCard({raw,localized:{title:"Recipe",ingredients:[original],steps:["Mix"]},lang,photo:raw.image,assetBase:"https://api.example.com",countryLabel:"Country"});
  const row='<li><span class="nk-std-amount"'+(amount?'':' aria-hidden="true"')+'>'+escape(amount)+'</span><span>'+escape(name)+'</span></li>';
  assert.ok(html.includes(row),lang+": "+original);
 }
});

 test("small screens scroll the original title, photo, stats and recipe together; footer is outside, desktop and print preserved",()=>{
 for(const lang of Object.keys(CARD_LABELS)){
  const raw=sample();const html=buildStandardCard({raw,localized:sourceText(raw),lang,photo:raw.image,assetBase:"https://api.example.com",countryLabel:"Türkiye"});
  const body=html.indexOf('<div class="nk-std-body">'),header=html.indexOf('<header class="nk-std-fixed">'),photo=html.indexOf('<details class="nk-std-photo-zoom">'),stats=html.indexOf('<div class="nk-std-stats">'),scroll=html.indexOf('<div class="nk-std-scroll">'),footer=html.indexOf('<footer class="nk-std-footer">');
  assert.ok(body>=0&&body<header&&header<photo&&photo<stats&&stats<scroll&&scroll<footer);
  assert.match(html,/<\/div><\/div><footer class="nk-std-footer">/);
  assert.match(html,/\.nk-std-body\{display:contents\}/);
  assert.match(html,/@media\(max-width:580px\),\(max-height:560px\)\{\s*\.nk-std-card>\.nk-std-body\{display:block;flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior:contain\}/);
  assert.match(html,/\.nk-std-body>\.nk-std-scroll\{overflow:visible;mask-image:none;-webkit-mask-image:none;scrollbar-gutter:auto\}/);
  assert.match(html,/@media print\{\.nk-std-card>\.nk-std-body\{display:contents;overflow:visible\}/);
  assert.match(html,/\.nk-std-preview \.nk-std-card>\.nk-std-body\{display:contents;overflow:visible\}/);
 }
});
