import {createHash,randomUUID} from "node:crypto";

export const STANDARD_CARD_VERSION = "standard-dynamic-v1";
export const CARD_LABELS = Object.freeze({
 en:["Servings","Preparation","Cooking","Resting","Ingredients","Method","Source","Recipes come to life","All rights reserved","min","h","servings"],
 tr:["Porsiyon","Hazırlık","Pişirme","Dinlenme","Malzemeler","Yapılışı","Kaynak","Tarifler hayat bulur","Tüm hakları saklıdır","dk","saat","kişi"],
 de:["Portionen","Vorbereitung","Garzeit","Ruhezeit","Zutaten","Zubereitung","Quelle","Rezepte werden lebendig","Alle Rechte vorbehalten","Min.","Std.","Portionen"],
 fr:["Portions","Préparation","Cuisson","Repos","Ingrédients","Préparation","Source","Les recettes prennent vie","Tous droits réservés","min","h","portions"],
 es:["Porciones","Preparación","Cocción","Reposo","Ingredientes","Preparación","Fuente","Las recetas cobran vida","Todos los derechos reservados","min","h","porciones"],
 pt:["Porções","Preparo","Cozimento","Repouso","Ingredientes","Modo de preparo","Fonte","As receitas ganham vida","Todos os direitos reservados","min","h","porções"],
 ru:["Порции","Подготовка","Приготовление","Отдых","Ингредиенты","Приготовление","Источник","Рецепты оживают","Все права защищены","мин","ч","порции"],
 ar:["الحصص","التحضير","الطهي","الراحة","المكونات","طريقة التحضير","المصدر","الوصفات تنبض بالحياة","جميع الحقوق محفوظة","دقيقة","ساعة","حصص"],
 ja:["人数","準備","調理","休ませる時間","材料","作り方","出典","レシピが生きる","無断転載を禁じます","分","時間","人分"],
 zh:["份量","准备","烹饪","静置","食材","制作方法","来源","让食谱焕发生机","保留所有权利","分钟","小时","份"]
});
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clean=v=>String(v??"").trim();
const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const validLang=lang=>Object.hasOwn(CARD_LABELS,lang);
const textLines=v=>Array.isArray(v)?v.map(x=>clean(x?.original||x?.name||x?.step||x)).filter(Boolean):clean(v).replace(/\\n/g,"\n").split(/\r?\n|\s*;\s*/).map(clean).filter(Boolean);
export function sourceText(raw) {
 const title=clean(raw.adminTitleTr||raw.title);
 const ingredients=textLines(raw.adminIngredientsTr||raw.ingredients);
 const rawSteps=raw.adminInstructionsTr||raw.instructions||raw.steps;
 const steps=(Array.isArray(rawSteps)?textLines(rawSteps):clean(rawSteps).replace(/\\n/g,"\n").split(/\r?\n|(?=\s*\d{1,3}[.)]\s+)/)).map(x=>x.replace(/^\s*\d{1,3}[.)]\s*/,"").trim()).filter(Boolean);
 return {title,ingredients,steps};
}
export function translatedText(localized,recipeSteps) {
 const arr=[localized.extendedIngredients,localized.usedIngredients,localized.ingredients].find(x=>Array.isArray(x)&&x.length);
 return {title:clean(localized.title),ingredients:textLines(arr||localized.ingredientsText),steps:recipeSteps(localized).map(clean).filter(Boolean)};
}
export function semanticRevision(raw) {
 return digest({...sourceText(raw),country:clean(raw.country||raw.cuisine),category:clean(raw.category||raw.dishType||raw.type),originalTitle:clean(raw.originalTitle||raw.originalName),region:clean(raw.region||raw.relatedCountryRegion)});
}
export function fullRevision(raw,photo) {
 return digest({semantic:semanticRevision(raw),photo,servings:raw.servings,prep:raw.prepTimeText||raw.prepTime,cook:raw.cookTimeText||raw.cookTime,passive:raw.passiveTimeText,source:raw.verificationSource||raw.sourceUrl});
}
export const translationRevision=localized=>digest(localized);
export const standardActive=(raw,lang)=>validLang(lang)&&raw?.standardCardLanguages?.[lang]?.version===STANDARD_CARD_VERSION;
export function readyTranslation({raw,localized,lang,recipeSteps,validate,provider}) {
 const src=sourceText(raw);
 if(!src.title||!src.ingredients.length||!src.steps.length)throw Error("Recipe source incomplete");
 if(!localized||localized._translationUnavailable||localized._localizedLang!==lang||localized._detailsLocalized!==true)throw Error("Selected language unavailable");
 const out=translatedText(localized,recipeSteps);
 if(!out.title||out.ingredients.length!==src.ingredients.length||out.steps.length!==src.steps.length)throw Error("Localized recipe content count mismatch");
 const issues=validate(src,out,lang);
 if(issues.length)throw Error("Recipe translation validation failed: "+issues.join("; "));
 const previous=raw.standardCardLanguages?.[lang];
 // A stored translation without a changed text is stale after source text changes.
 if(lang!=="tr"&&!["openai","deepl"].includes(provider)&&previous?.semanticRevision&&previous.semanticRevision!==semanticRevision(raw)&&previous.translationRevision===translationRevision(out))throw Error("Updated translation required");
 return out;
}
function absoluteAsset(value,base) {
 if(!clean(value))return "";
 try{const u=new URL(String(value),base);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password?u.href:""}catch{return ""}
}
function displayDuration(value,labels) {
 const raw=clean(value);
 if(!raw)return "";
 const normalized=raw.replace(/\s*\(pişirme yok\)\s*$/iu,"").trim();
 const pattern=/(\d+(?:[.,]\d+)?)\s*(dk|dakika|min(?:utes?)?\.?|saat|hours?|hrs?\.?|h)/giu;
 const parts=[...normalized.matchAll(pattern)];
 if(parts.length&&normalized.replace(pattern,"").trim()===""){
   return parts.map(m=>m[1]+(/^(saat|hours?|hrs?\.?|h)$/i.test(m[2])?" "+labels[10]:" "+labels[9])).join(" ");
 }
 if(/^\d+(?:[.,]\d+)?$/.test(normalized))return normalized+" "+labels[9];
 return "";
}
function servings(value,labels) {
 const m=clean(value).match(/^\s*(\d+(?:\s*[-–]\s*\d+)?)(?:\s|$)/);return m?m[1]+" "+labels[11]:"";
}
// Display-only parsing: preserve the original text, digits, units and fractions.
const amountDigit=String.raw`\p{Nd}+(?:[.,٫٬]\p{Nd}+)?`;
const amountFraction=String.raw`(?:\p{Nd}+\s*[/⁄]\s*\p{Nd}+|[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])`;
const amountAtom=String.raw`(?:${amountDigit}\s+${amountFraction}|${amountDigit}[¼½¾⅓⅔⅛⅜⅝⅞]|${amountFraction}|${amountDigit})`;
const amountNumber=String.raw`(?:${amountAtom}(?:\s*[-–—]\s*${amountAtom})?)`;
const amountUnit=String.raw`(?:kg|mg|g|ml|cl|dl|l|oz|lbs?|tsp|tbsp|cups?|tablespoons?|teaspoons?|cloves?|pieces?|lit(?:er|re)s?|grams?|kilograms?|yemek\s+kaşığı|tatlı\s+kaşığı|çay\s+kaşığı|su\s+bardağı|yk|çk|diş|adet|dal|şerit|г|кг|мг|мл|л|ст\.\s*л\.|ч\.\s*л\.|غرام|جرام|كغ|ملغ|مل|غ|جم|لتر|كوب|أكواب|ملعقة\s+(?:كبيرة|صغيرة)|c\.\s*à\s*(?:soupe|café)|cucharadas?|cucharaditas?|colher(?:es)?\s+de\s+(?:sopa|chá)|xícaras?|tasses?|cuillères?\s+à\s+(?:soupe|café)|EL|TL)`;
const eastUnit=String.raw`(?:千克|公斤|毫克|毫升|公升|克|升|杯|茶匙|汤匙|个|片|根|颗|個|枚|本|粒|袋|合|カップ|大さじ|小さじ|グラム|キログラム)`;
const leadingKnown=new RegExp(String.raw`^(${amountNumber}\s*(?:${eastUnit}|${amountUnit}(?=\s|$|\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana})))\s*(.+)$`,"iu");
const leadingNumber=new RegExp(String.raw`^(${amountNumber})\s+(.+)$`,"u");
const amountOnly=new RegExp(String.raw`^${amountNumber}(?:\s*(?:${eastUnit}|${amountUnit}))?$`,"iu");
const trailingKnown=new RegExp(String.raw`^(.+?)\s*(${amountNumber}\s*(?:${eastUnit}|${amountUnit}))$`,"iu");
const japaneseMeasure=String.raw`(?:大さじ|小さじ)\s*${amountNumber}`;
const japaneseMeasureOnly=new RegExp("^"+japaneseMeasure+"$","u");
const japaneseLeading=new RegExp("^("+japaneseMeasure+")\\s*(.+)$","u");
const japaneseTrailing=new RegExp("^(.+?)\\s*("+japaneseMeasure+")$","u");
function splitIngredient(v,lang) {
 // Prefer explicitly recognized amounts. Unrecognized rows remain intact.
 const text=clean(v);
 if(text.length>512||amountOnly.test(text)||(lang==="ja"&&japaneseMeasureOnly.test(text)))return ["",text];
 if(lang==="ja"){
  const before=text.match(japaneseLeading),after=text.match(japaneseTrailing);
  if(before)return [before[1].trim(),before[2].trim()];
  if(after)return [after[2].trim(),after[1].trim()];
 }
 const leading=text.match(leadingKnown);
 if(leading&&leading[2].trim())return [leading[1].trim(),leading[2].trim()];
 // Japanese/Chinese translations often put the quantity after the ingredient.
 if(lang==="ja"||lang==="zh"){
  const trailing=text.match(trailingKnown);
  if(trailing&&/\p{L}/u.test(trailing[1]))return [trailing[2].trim(),trailing[1].trim()];
 }
 const number=text.match(leadingNumber);
 if(number&&number[2].trim())return [number[1].trim(),number[2].trim()];
 return ["",text];
}
const icons=[
 '<circle cx="9" cy="7" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5v1"/>',
 '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
 '<path d="M3 9h18M5 9l1 11h12l1-11M9 5h6m-3 0v4M2 12h3m14 0h3"/>',
 '<path d="M5 3h14M5 21h14M7 3c0 5 1 6 5 9-4 3-5 4-5 9M17 3c0 5-1 6-5 9 4 3 5 4 5 9"/>'
].map(p=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'+p+'</svg>');
export const STANDARD_CARD_CSS=`
@import url("https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Raleway:wght@400;600;700&display=swap");
.nk-std-card,.nk-std-card *{box-sizing:border-box}
.nk-std-card{--nk-green:#315c45;--nk-orange:#ef6a1a;--nk-bg:#fffaf3;--nk-line:#eadcc9;--nk-text:#172033;--nk-muted:#697386;position:relative;isolation:isolate;background:var(--nk-bg);color:var(--nk-text);width:min(100%,760px);margin:0 auto;container-type:inline-size;display:flex;flex-direction:column;height:calc(100dvh - var(--nk-header-offset,76px));max-height:none;overflow:hidden;text-align:start;font-family:Manrope,Arial,sans-serif!important}
.nk-std-card h1,.nk-std-card h2{font-family:Manrope,Arial,sans-serif!important;font-weight:600;line-height:1.12;color:var(--nk-green);margin:0;overflow-wrap:anywhere}
.nk-std-card p,.nk-std-card li,.nk-std-card span,.nk-std-card strong,.nk-std-card small{font-family:Manrope,Arial,sans-serif!important}
.nk-std-fixed{flex:0 0 auto;background:var(--nk-bg);padding:clamp(10px,2cqw,28px) clamp(12px,3.9cqw,42px) 0}
.nk-std-heading{display:grid;grid-template-columns:minmax(0,1fr) clamp(52px,10cqw,104px);gap:12px;align-items:center;margin-bottom:clamp(10px,1.9cqw,20px)}
.nk-std-country{display:flex;align-items:center;gap:10px;color:var(--nk-green);font-size:clamp(11px,1.85cqw,16px);font-weight:700;margin-bottom:clamp(6px,1cqw,12px);line-height:1.25}
.nk-std-country img{width:clamp(26px,4cqw,40px);height:auto;object-fit:contain;flex:none}
.nk-std-card h1{font-size:clamp(22px,4.3cqw,36px);text-align:start}
.nk-std-sub{margin:8px 0 0;color:var(--nk-orange);font-size:clamp(13px,2.1cqw,23px);font-weight:600;line-height:1.24;overflow-wrap:anywhere}
.nk-std-logo{width:100%;height:auto;object-fit:contain}
.nk-std-food{display:block;width:100%;height:clamp(130px,32dvh,330px);object-fit:cover;object-position:center;border-radius:clamp(8px,1.8cqw,22px);margin:0}
.nk-std-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(68px,1fr));gap:8px;padding:clamp(8px,1.6cqw,17px) 0;border-bottom:2px solid var(--nk-orange)}
.nk-std-stat{display:flex;gap:6px;align-items:center;min-width:0}
.nk-std-stat svg{width:clamp(17px,2.7cqw,30px);height:auto;flex:none;color:var(--nk-green)}
.nk-std-stat small{display:block;color:var(--nk-muted);font-size:clamp(9px,1.5cqw,15px);font-weight:700;line-height:1.2}
.nk-std-stat strong{display:block;color:var(--nk-green);font-size:clamp(13px,2.3cqw,26px);line-height:1.3;overflow-wrap:anywhere}
.nk-std-scroll{flex:1 1 0;min-height:0;overflow:auto;overscroll-behavior:contain;margin:6px 0 5px;padding:clamp(22px,3cqw,32px) clamp(12px,3.9cqw,42px) 22px;mask-image:linear-gradient(to bottom,transparent 0,#000 20px,#000 calc(100% - 18px),transparent 100%);-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 20px,#000 calc(100% - 18px),transparent 100%);scrollbar-gutter:stable}
.nk-std-cols{display:grid;grid-template-columns:minmax(0,41fr) minmax(0,55fr);gap:clamp(12px,3cqw,34px)}
.nk-std-card h2{font-family:Raleway,"Segoe UI",Arial,sans-serif!important;font-weight:600;text-align:center;font-size:clamp(20px,3.4cqw,27px);margin:0 0 12px}
.nk-std-card ul,.nk-std-card ol{list-style:none;margin:0;padding:0}
.nk-std-card li,.nk-std-card li span{font-family:Lato,"Segoe UI",Arial,sans-serif!important}.nk-std-card li{font-size:clamp(15px,2.3cqw,18px);font-weight:400;line-height:1.30;overflow-wrap:anywhere}
/* One shared label column and one gap for both ingredient and method rows.
   Logical alignment mirrors automatically in RTL; text remains readable on mobile. */
.nk-std-ingredients li,.nk-std-method li{display:grid;grid-template-columns:minmax(0,clamp(3.25rem,10cqw,4.5rem)) minmax(0,1fr);column-gap:clamp(8px,1.4cqw,12px);align-items:start}
.nk-std-ingredients li{border-bottom:1px solid var(--nk-line);padding:7px 0}
.nk-std-method li{margin-bottom:clamp(12px,2cqw,22px)}
.nk-std-amount,.nk-std-num{color:var(--nk-orange);font-weight:700;text-align:end;font-variant-numeric:tabular-nums;min-width:0;overflow-wrap:anywhere}
.nk-std-ingredients li>span:last-child,.nk-std-method li>span:last-child{min-width:0;text-align:start}
.nk-std-amount:empty{visibility:hidden}
.nk-std-source{border-top:1px solid var(--nk-line);padding:12px 0;color:var(--nk-muted);font-size:clamp(12px,1.7cqw,18px);overflow-wrap:anywhere}
.nk-std-source a{color:var(--nk-green)}
.nk-std-footer{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:5px;flex:0 0 auto;background:var(--nk-bg);border-top:1px solid var(--nk-line);margin:0 clamp(12px,3.9cqw,42px);padding:7px 0 max(5px,env(safe-area-inset-bottom,0px));font-size:clamp(11px,1.7cqw,15px);color:var(--nk-muted)}
.nk-std-brand{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:8px;color:var(--nk-green)}
.nk-std-brand img{width:clamp(24px,3.7cqw,35px);height:auto}
.nk-std-card[dir=rtl] .nk-std-heading,.nk-std-card[dir=rtl] .nk-std-cols{direction:rtl}
@media(max-width:580px){.nk-std-card{width:100%;height:calc(100dvh - var(--nk-header-offset,60px))}.nk-std-fixed{padding-top:9px}.nk-std-food{height:clamp(120px,28dvh,245px)}.nk-std-cols{grid-template-columns:1fr;gap:20px}.nk-std-method{border-top:2px solid var(--nk-orange);padding-top:18px}.nk-std-card li{font-size:15px}.nk-std-card h2{font-size:23px}.nk-std-method li{margin-bottom:13px}.nk-std-stat{gap:4px}.nk-std-stat small{font-size:9px}.nk-std-stats{gap:5px}.nk-std-heading{gap:8px}.nk-std-stats svg{width:17px}.nk-std-scroll{min-height:0}.nk-std-footer{padding:4px 0 max(4px,env(safe-area-inset-bottom,0px));gap:2px}.nk-std-brand{gap:5px}.nk-std-ingredients li{padding:5px 0}}
@media(max-height:560px){.nk-std-food{height:clamp(70px,19dvh,125px)}.nk-std-heading{margin-bottom:6px}.nk-std-card h1{font-size:clamp(18px,3.2cqw,32px)}.nk-std-stats{padding:5px 0}.nk-std-fixed{padding-top:6px}.nk-std-scroll{min-height:0}}
@media print{.nk-std-card{height:auto;max-height:none;overflow:visible}.nk-std-scroll{overflow:visible;mask-image:none;-webkit-mask-image:none}.nk-std-food{height:auto;max-height:470px}}
.nk-std-preview .nk-std-card{height:auto;max-height:none;overflow:visible}.nk-std-preview .nk-std-scroll{overflow:visible;mask-image:none;-webkit-mask-image:none}.nk-std-preview .nk-std-food{height:auto;aspect-ratio:2.05;max-height:none}
`;
export function buildStandardCard({raw,localized,lang,photo,flag,assetBase,countryLabel}) {
 const l=CARD_LABELS[lang];if(!l)throw Error("Unsupported language");
 const logo=absoluteAsset("/standard-card-logo.png",assetBase);
 const image=absoluteAsset(photo,assetBase);if(!image||!logo)throw Error("Recipe photo unavailable");
 const flagUrl=absoluteAsset(flag,assetBase);
 const title=clean(raw.originalTitle||raw.originalName||raw.adminTitleTr||raw.title);
 const subtitle=localized.title===title?"":localized.title;
 const country=[countryLabel,clean(raw.region||raw.relatedCountryRegion),clean(localized.category||localized.dishType)].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(" · ");
 const stats=[servings(raw.servings,l),displayDuration(raw.prepTimeText||raw.prepTime,l),displayDuration(raw.cookTimeText||raw.cookTime,l),displayDuration(raw.passiveTimeText,l)].map((v,i)=>v?'<div class="nk-std-stat">'+icons[i]+'<div><small>'+esc(l[i])+'</small><strong>'+esc(v)+'</strong></div></div>':"").join("");
 const ingredientList=localized.ingredients.map(v=>{const [amount,name]=splitIngredient(v,lang);return '<li><span class="nk-std-amount"'+(amount?'':' aria-hidden="true"')+'>'+esc(amount)+'</span><span>'+esc(name)+'</span></li>'}).join("");
 const instructions=localized.steps.map((v,i)=>'<li><span class="nk-std-num">'+String(i+1).padStart(2,"0")+'</span><span>'+esc(v)+'</span></li>').join("");
 const source=clean(raw.verificationSource||raw.sourceUrl);
 const sourceHref=/^https?:\/\//i.test(source)?absoluteAsset(source,assetBase):(/^https?:\/\//i.test(clean(raw.sourceUrl))?absoluteAsset(raw.sourceUrl,assetBase):"");
 const sourceHTML=source?'<div class="nk-std-source"><strong>'+esc(l[6])+': </strong>'+(sourceHref?'<a href="'+esc(sourceHref)+'" target="_blank" rel="noopener noreferrer">'+esc(source)+'</a>':esc(source))+'</div>':"";
 return '<style>'+STANDARD_CARD_CSS+'</style><article class="nk-std-card" lang="'+esc(lang)+'" dir="'+(lang==="ar"?"rtl":"ltr")+'"><header class="nk-std-fixed"><div class="nk-std-heading"><div><div class="nk-std-country">'+(flagUrl?'<img src="'+esc(flagUrl)+'" alt="">':'')+'<span>'+esc(country)+'</span></div><h1>'+esc(title)+'</h1>'+(subtitle?'<p class="nk-std-sub">'+esc(subtitle)+'</p>':'')+'</div><img class="nk-std-logo" src="'+esc(logo)+'" alt="Nili’s Kitchen"></div><img class="nk-std-food" src="'+esc(image)+'" alt="'+esc(title)+'"><div class="nk-std-stats">'+stats+'</div></header><div class="nk-std-scroll"><div class="nk-std-cols"><section class="nk-std-ingredients"><h2>'+esc(l[4])+'</h2><ul>'+ingredientList+'</ul></section><section class="nk-std-method"><h2>'+esc(l[5])+'</h2><ol>'+instructions+'</ol></section></div>'+sourceHTML+'</div><footer class="nk-std-footer"><div class="nk-std-brand"><img src="'+esc(logo)+'" alt=""><strong>NILI’S KITCHEN</strong><span>· '+esc(l[7])+'</span></div><span>© '+new Date().getFullYear()+' · '+esc(l[8])+'</span></footer></article>';
}

export function mountStandardCardRoutes(app,{readRecipes,writeRecipes,localize,mapRecipe,recipeSteps,validate,assetBase,resolvePhoto,resolveFlag,provider,enabled=()=>true}){
 const previews=new Map();
 const find=(id,list=readRecipes())=>list.find(r=>String(r.id)===String(id).replace(/^nili-/,"")&&r.status==="approved"&&r.publishEnabled!==false&&!r.archived&&!r.deleted);
 const failure=(res,status,error)=>res.status(status).json({success:false,error});
 const make=async(raw,lang)=>{
  const mapped=mapRecipe(raw),photo=resolvePhoto(raw,mapped);
  if(!photo)throw Error("Published recipe photo unavailable");
  const loc=await localize(mapped,lang);
  const lines=readyTranslation({raw,localized:loc,lang,recipeSteps,validate,provider:provider()});
  const origin=resolveFlag(raw,loc,lang);
  const html=buildStandardCard({raw,localized:{...lines,category:loc.category||loc.dishType},lang,photo,flag:origin.flag,countryLabel:origin.label,assetBase});
  return {html,revision:fullRevision(raw,photo),semanticRevision:semanticRevision(raw),translationRevision:translationRevision(lines)};
 };
 app.get("/public-standard-card/:id",async(req,res)=>{
  const lang=clean(req.query.lang).toLowerCase(),raw=find(req.params.id);
  if(!enabled()||!raw||!standardActive(raw,lang))return failure(res,404,"New standard not active");
  try{const card=await make(raw,lang);res.set("Cache-Control","no-store");return res.json({success:true,html:card.html,version:STANDARD_CARD_VERSION});}
  catch(e){return failure(res,409,"Current selected-language card unavailable");}
 });
 app.post("/admin/recipe-card/:id/:lang/standard-preview",async(req,res)=>{
  const raw=find(req.params.id),lang=clean(req.params.lang).toLowerCase();
  if(!raw||!validLang(lang))return failure(res,404,"Recipe or language not found");
  try{
   const result=await make(raw,lang);const token=randomUUID();
   const now=Date.now();for(const [key,item] of previews)if(item.expires<now)previews.delete(key);
   while(previews.size>=1000)previews.delete(previews.keys().next().value);
   previews.set(token,{id:String(raw.id),lang,...result,html:undefined,expires:now+30*60*1000});
   return res.json({success:true,html:result.html,token,version:STANDARD_CARD_VERSION});
  }catch(e){return failure(res,409,e.message);}
 });
 app.post("/admin/recipe-card/:id/:lang/standard-approve",(req,res)=>{
  const lang=clean(req.params.lang).toLowerCase(),token=clean(req.body?.token),preview=previews.get(token);
  if(!preview||preview.expires<Date.now()||preview.id!==String(req.params.id)||preview.lang!==lang)return failure(res,409,"Preview expired or mismatched");
  const list=readRecipes(),raw=find(req.params.id,list);
  if(!raw||fullRevision(raw,resolvePhoto(raw,mapRecipe(raw)))!==preview.revision)return failure(res,409,"Recipe or photo changed; preview again");
  raw.standardCardLanguages={...(raw.standardCardLanguages||{}),[lang]:{version:STANDARD_CARD_VERSION,approvedAt:new Date().toISOString(),semanticRevision:preview.semanticRevision,translationRevision:preview.translationRevision}};
  // Preserve all legacy URLs, files and statuses. No old-card writer is called.
  writeRecipes(list,{reason:"standard-card-approve-"+lang});
  previews.delete(token);
  return res.json({success:true,lang,version:STANDARD_CARD_VERSION});
 });
 app.post("/admin/recipe-card/:id/:lang/standard-disable",(req,res)=>{
  const lang=clean(req.params.lang).toLowerCase(),list=readRecipes(),raw=find(req.params.id,list);
  if(!raw||!validLang(lang))return failure(res,404,"Recipe or language not found");
  raw.standardCardLanguages={...(raw.standardCardLanguages||{})};delete raw.standardCardLanguages[lang];
  writeRecipes(list,{reason:"standard-card-disable-"+lang});
  return res.json({success:true,lang});
 });
}
