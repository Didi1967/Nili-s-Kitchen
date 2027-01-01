import {createHash,randomUUID} from "node:crypto";
import {splitInstructionText} from "./card-localization-validation.mjs";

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
 const steps=Array.isArray(rawSteps)?textLines(rawSteps).map(x=>x.replace(/^\s*\d{1,3}[.)]\s*/,"").trim()).filter(Boolean):splitInstructionText(rawSteps);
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
 return digest({semantic:semanticRevision(raw),photo,servings:raw.servings,prep:raw.prepTimeText||raw.prepTime,cook:raw.cookTimeText||raw.cookTime,passive:raw.passiveTimeText,difficulty:raw.difficulty,servingSuggestion:raw.servingSuggestion,allergens:raw.allergens,caloriesPerServing:raw.caloriesPerServing??raw.kcalPerServing,source:raw.sourceUrl||raw.verificationSource});
}
export const translationRevision=localized=>digest(localized);
export const standardActive=(raw,lang)=>validLang(lang)&&raw?.standardCardLanguages?.[lang]?.version===STANDARD_CARD_VERSION;
// Published pilot translations are reused verbatim; no translation provider is called.
export function canonicalPilotTranslation(value){
 if(!value||typeof value.title!=="string"||!value.title.trim()||!Array.isArray(value.ingredients)||!Array.isArray(value.steps)||![...value.ingredients,...value.steps].every(x=>typeof x==="string"&&x.trim()))throw Error("Invalid pilot translation");
 const out={title:value.title,ingredients:value.ingredients.slice(),steps:value.steps.slice()};
 for(const k of ["country","category","region"]){
  if(value[k]!=null&&typeof value[k]!=="string")throw Error("Invalid pilot metadata");
  out[k]=value[k]||"";
 }
 return out;
}
export function checkedPilotTranslation(raw,lang,record,validate){
 const src=sourceText(raw),v=canonicalPilotTranslation(record.pilotTranslation);
 if(!["pilot","generated"].includes(record.translationSource)||record.semanticRevision!==semanticRevision(raw)||record.translationRevision!==translationRevision(v)||!src.title||!src.ingredients.length||!src.steps.length||v.ingredients.length!==src.ingredients.length||v.steps.length!==src.steps.length)throw Error("Pilot source or translation changed");
 const issues=validate(src,v,lang);
 if(issues.length)throw Error("Pilot translation validation failed");
 return v;
}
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
const DIFFICULTY_LABELS=Object.freeze({
 tr:["Zorluk","Kolay","Orta","Zor"],en:["Difficulty","Easy","Medium","Hard"],de:["Schwierigkeit","Einfach","Mittel","Schwer"],fr:["Difficulté","Facile","Moyen","Difficile"],es:["Dificultad","Fácil","Media","Difícil"],pt:["Dificuldade","Fácil","Média","Difícil"],ru:["Сложность","Легко","Средне","Сложно"],ar:["الصعوبة","سهل","متوسط","صعب"],ja:["難易度","簡単","普通","難しい"],zh:["难度","简单","中等","困难"]
});
function displayDifficulty(value,lang){
 const k=clean(value).toLowerCase().normalize("NFD").replace(/\p{M}/gu,"");
 const levels=[["kolay","easy","simple"],["orta","medium","moderate","intermediate"],["zor","hard","difficult","advanced"]];
 const i=levels.findIndex(group=>group.includes(k));
 return i<0?"—":DIFFICULTY_LABELS[lang][i+1];
}
const EXTRA_LABELS=Object.freeze({
 tr:["Servis önerisi","Diğer bilgiler","Alerjenler","Kalori / porsiyon","Toplam süre","Sıcaklık","Orijinal kayıt (TR)"],
 en:["Serving suggestion","Other information","Allergens","Calories / serving","Total time","Temperature","Original record (TR)"],
 de:["Serviervorschlag","Weitere Informationen","Allergene","Kalorien / Portion","Gesamtzeit","Temperatur","Originalangabe (TR)"],
 fr:["Suggestion de service","Autres informations","Allergènes","Calories / portion","Temps total","Température","Donnée originale (TR)"],
 es:["Sugerencia de servicio","Otros datos","Alérgenos","Calorías / porción","Tiempo total","Temperatura","Dato original (TR)"],
 pt:["Sugestão de serviço","Outras informações","Alérgenos","Calorias / porção","Tempo total","Temperatura","Dado original (TR)"],
 ru:["Рекомендация по подаче","Дополнительная информация","Аллергены","Калории / порция","Общее время","Температура","Исходные данные (TR)"],
 ar:["اقتراح التقديم","معلومات أخرى","مسببات الحساسية","السعرات لكل حصة","الوقت الإجمالي","الحرارة","السجل الأصلي (TR)"],
 ja:["盛り付けの提案","その他の情報","アレルゲン","1人分のカロリー","合計時間","温度","原文 (TR)"],
 zh:["佐餐建议","其他信息","过敏原","每份热量","总时间","温度","原始记录 (TR)"]
});
// Exact source-bound translations; changing the approved text invalidates these entries.
const EXTRA_TRANSLATIONS=Object.freeze({
 "Belirtilen malzemelerde zorunlu ana alerjen yok; kıyma ve salçanın ambalaj etiketi kontrol edilmeli.":{
  en:"No major allergens requiring declaration are present in the listed ingredients; check the packaging labels of the minced meat and tomato paste.",
  de:"Die aufgeführten Zutaten enthalten keine deklarationspflichtigen Hauptallergene; die Verpackungsetiketten des Hackfleischs und Tomatenmarks sind zu prüfen.",
  fr:"Les ingrédients indiqués ne contiennent pas d’allergènes majeurs à déclaration obligatoire ; vérifier les étiquettes de la viande hachée et du concentré de tomate.",
  es:"Los ingredientes indicados no contienen alérgenos principales de declaración obligatoria; comprobar las etiquetas de la carne picada y el concentrado de tomate.",
  pt:"Os ingredientes indicados não contêm alergénios principais de declaração obrigatória; verificar os rótulos da carne picada e do concentrado de tomate.",
  ru:"В указанных ингредиентах нет основных аллергенов, подлежащих обязательному указанию; проверьте этикетки на упаковках фарша и томатной пасты.",
  ar:"لا تحتوي المكونات المذكورة على مسببات الحساسية الرئيسية التي يجب التصريح عنها؛ يجب التحقق من ملصقات عبوات اللحم المفروم ومعجون الطماطم.",
  ja:"記載された材料には表示義務のある主要アレルゲンはありません。ひき肉とトマトペーストの包装表示を確認してください。",
  zh:"所列食材不含必须标注的主要过敏原；请检查绞肉和番茄膏的包装标签。"
 },
 "Şehriyeli pirinç pilavı, cacık ve maydanozla sıcak servis edin.":{
  en:"Serve hot with rice pilaf with vermicelli, cacık (cucumber yogurt) and parsley.",
  de:"Heiß mit Reis-Pilaw mit Fadennudeln, Cacık (Gurkenjoghurt) und Petersilie servieren.",
  fr:"Servir chaud avec du riz pilaf aux vermicelles, du cacık (yaourt au concombre) et du persil.",
  es:"Servir caliente con arroz pilaf con fideos, cacık (yogur con pepino) y perejil.",
  pt:"Servir quente com arroz pilaf com aletria, cacık (iogurte com pepino) e salsa.",
  ru:"Подавайте горячим с рисовым пилавом с вермишелью, джаджиком (йогуртом с огурцом) и петрушкой.",
  ar:"يُقدّم ساخناً مع أرز بالشعيرية وجاجيك (لبن بالخيار) والبقدونس.",
  ja:"温かいうちに、細麺入りライスピラフ、ジャジュク（キュウリ入りヨーグルト）、パセリを添えて提供してください。",
  zh:"趁热搭配细面米饭、黄瓜酸奶和欧芹食用。"
 }
});
const ALLERGEN_PENDING=Object.freeze({
 en:"Allergen translation unavailable. Check the original information and ingredient labels before eating.",
 de:"Allergenübersetzung nicht verfügbar. Vor dem Verzehr die Originalangaben und Zutatenetiketten prüfen.",
 fr:"Traduction des allergènes indisponible. Vérifier les informations originales et les étiquettes avant consommation.",
 es:"Traducción de alérgenos no disponible. Consulte la información original y las etiquetas antes de consumir.",
 pt:"Tradução de alergénios indisponível. Consulte a informação original e os rótulos antes de consumir.",
 ru:"Перевод сведений об аллергенах недоступен. Перед употреблением проверьте исходную информацию и этикетки.",
 ar:"ترجمة معلومات الحساسية غير متاحة. تحقّق من المعلومات الأصلية وملصقات المكونات قبل تناول الطعام.",
 ja:"アレルゲン情報の翻訳は未提供。食べる前に原文と材料の表示を確認してください。",
 zh:"过敏原信息译文暂不可用。食用前请核对原始信息和食材标签。"
});
function currentExtraText(raw,localized,lang,field){
 const value=clean(raw[field]);if(!value)return "";
 if(lang==="tr")return value;
 const candidate=raw.localizations?.[lang]||{};
 if(clean(candidate[field+"Source"])===value&&clean(candidate[field])&&clean(candidate[field])!==value)return clean(candidate[field]);
 if(clean(localized[field+"Source"])===value&&clean(localized[field])&&clean(localized[field])!==value)return clean(localized[field]);
 if(Object.hasOwn(EXTRA_TRANSLATIONS,value)&&Object.hasOwn(EXTRA_TRANSLATIONS[value],lang))return EXTRA_TRANSLATIONS[value][lang];
 if(field==="servingSuggestion"){
  const normalized=v=>clean(v).replace(/[.!?]+$/,"").trim();
  const idx=sourceText(raw).steps.findIndex(step=>normalized(step)===normalized(value));
  if(idx>=0&&clean(localized.steps?.[idx]))return clean(localized.steps[idx]);
 }
 return "";
}
function renderExtraCardInfo(raw,localized,lang,l){
 const x=EXTRA_LABELS[lang],serving=currentExtraText(raw,localized,lang,"servingSuggestion");
 const recordAllergens=clean(raw.allergens);
 const translatedAllergens=currentExtraText(raw,localized,lang,"allergens");
 const calories=clean(raw.caloriesPerServing??raw.kcalPerServing);
 const calorieLabel=/^\d+(?:[.,]\d+)?\s*(?:kcal)?$/i.test(calories)?calories.replace(/\s*kcal$/i,"")+" kcal":"";
 const rows=[[x[2],translatedAllergens||(recordAllergens?ALLERGEN_PENDING[lang]:""),false,5],[x[3],calorieLabel,false,6]].filter(([,v])=>v);
 const serve=serving?'<section class="nk-std-serving"><h2>'+esc(x[0])+'</h2><p>'+esc(serving)+'</p></section>':"";
 const other=rows.length?'<section class="nk-std-extra" aria-label="'+esc(x[1])+'">'+rows.map(([label,value,original,icon])=>'<div class="nk-std-stat">'+icons[icon]+'<div><small>'+esc(label)+'</small><strong>'+(original?'<span lang="tr">'+esc(value)+'</span>':esc(value))+'</strong>'+(original?'<small>'+esc(x[6])+'</small>':"")+'</div></div>').join("")+'</section>':"";
 return serve+other;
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
 '<path d="M5 3h14M5 21h14M7 3c0 5 1 6 5 9-4 3-5 4-5 9M17 3c0 5-1 6-5 9 4 3 5 4 5 9"/>',
 '<path d="M4 19v-4m5 4V10m5 9V6m5 13V3M3 21h18"/>',
 '<path d="M12 3 2.5 20h19L12 3Z M12 9v5 M12 17h.01"/>',
 '<path d="M12 22c-5 0-8-3-8-7 0-4 3-7 5-9 0 3 2 4 3 4 2-3 2-5 1-8 5 4 7 8 7 13 0 4-3 7-8 7Z"/>'
].map(p=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'+p+'</svg>');
export const STANDARD_CARD_CSS=`
@import url("https://fonts.googleapis.com/css2?family=Nunito:wght@400;500;600;700&display=swap");
.nk-std-card,.nk-std-card *{box-sizing:border-box}
.nk-std-card{--nk-green:#315c45;--nk-orange:#ef6a1a;--nk-bg:#fffaf3;--nk-line:#eadcc9;--nk-text:#172033;--nk-muted:#697386;position:relative;isolation:isolate;background:var(--nk-bg);color:var(--nk-text);width:min(100%,760px);margin:0 auto;container-type:inline-size;display:flex;flex-direction:column;height:calc(100dvh - var(--nk-header-offset,76px));max-height:none;overflow:hidden;text-align:start;font-family:Nunito,"Segoe UI",Arial,sans-serif!important}
.nk-std-card h1,.nk-std-card h2{font-family:Nunito,"Segoe UI",Arial,sans-serif!important;font-weight:600;line-height:1.12;color:var(--nk-green);margin:0;overflow-wrap:anywhere}
.nk-std-card p,.nk-std-card li,.nk-std-card span,.nk-std-card strong,.nk-std-card small{font-family:Nunito,"Segoe UI",Arial,sans-serif!important}
.nk-std-fixed{flex:0 0 auto;background:var(--nk-bg);padding:clamp(10px,2cqw,28px) clamp(12px,3.9cqw,42px) 0}
.nk-std-heading{display:grid;grid-template-columns:minmax(0,1fr) clamp(52px,10cqw,104px);gap:12px;align-items:center;margin-bottom:clamp(10px,1.9cqw,20px)}
.nk-std-country{display:flex;align-items:center;gap:10px;color:var(--nk-green);font-size:clamp(10px,1.628cqw,14.08px);font-weight:700;margin-bottom:clamp(6px,1cqw,12px);line-height:1.25}
.nk-std-country img{width:clamp(26px,4cqw,40px);height:auto;object-fit:contain;flex:none}
.nk-std-card h1{font-size:clamp(19.36px,3.784cqw,31.68px);text-align:start}
.nk-std-sub{margin:8px 0 0;color:var(--nk-orange);font-size:clamp(11.44px,1.848cqw,20.24px);font-weight:600;line-height:1.24;overflow-wrap:anywhere}
.nk-std-logo{width:100%;height:auto;object-fit:contain}
.nk-std-photo-zoom{display:block;width:100%;height:clamp(180px,45dvh,460px);margin:0}
.nk-std-photo-zoom summary{display:block;position:relative;list-style:none;height:100%;cursor:zoom-in;border-radius:clamp(8px,1.8cqw,22px)}
.nk-std-photo-zoom summary::-webkit-details-marker{display:none}
.nk-std-photo-zoom summary::marker{content:""}
.nk-std-photo-zoom summary::after{content:"+";position:absolute;inset-inline-end:9px;bottom:9px;border-radius:50%;width:28px;height:28px;display:grid;place-items:center;background:#fffaf3ed;color:var(--nk-green);font-size:20px;font-weight:700;line-height:1;box-shadow:0 1px 5px #0003}
.nk-std-food{display:block;width:100%;height:100%;object-fit:cover;object-position:center;border-radius:clamp(8px,1.8cqw,22px);margin:0}
.nk-std-photo-zoom[open] summary{position:absolute;inset:0;z-index:30;height:100%;border-radius:0;background:#111;cursor:zoom-out;padding:8px}
.nk-std-photo-zoom[open] summary::after{content:"×";inset-inline-end:12px;top:12px;bottom:auto;width:36px;height:36px;font-size:25px}
.nk-std-photo-zoom[open] .nk-std-food{object-fit:contain;border-radius:0}
.nk-std-photo-zoom summary:focus-visible{outline:2px solid var(--nk-orange);outline-offset:2px}
.nk-std-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:clamp(8px,1.6cqw,17px) 0;border-bottom:2px solid var(--nk-orange)}
.nk-std-stat{display:flex;gap:6px;align-items:center;min-width:0}
.nk-std-stat svg{width:clamp(17px,2.7cqw,30px);height:auto;flex:none;color:var(--nk-orange)}
.nk-std-stat>div{min-width:0}.nk-std-stat small{overflow-wrap:anywhere;display:block;color:var(--nk-muted);font-size:clamp(9px,1.32cqw,13.2px);font-weight:700;line-height:1.2}
.nk-std-rest{display:block;font-size:9px;color:var(--nk-muted);margin-top:2px;overflow-wrap:anywhere}.nk-std-stat strong{display:block;color:var(--nk-green);font-size:clamp(11.44px,2.024cqw,22.88px);line-height:1.3;overflow-wrap:anywhere}
.nk-std-body{display:contents}
.nk-std-scroll{flex:1 1 0;min-height:0;overflow:auto;overscroll-behavior:contain;margin:6px 0 5px;padding:clamp(22px,3cqw,32px) clamp(12px,3.9cqw,42px) 22px;mask-image:linear-gradient(to bottom,transparent 0,#000 20px,#000 calc(100% - 18px),transparent 100%);-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 20px,#000 calc(100% - 18px),transparent 100%);scrollbar-gutter:stable}
.nk-std-cols{display:grid;grid-template-columns:minmax(0,41fr) minmax(0,55fr);gap:clamp(12px,3cqw,34px)}
.nk-std-card h2{font-family:Nunito,"Segoe UI",Arial,sans-serif!important;font-weight:600;text-align:center;font-size:clamp(17.6px,2.992cqw,23.76px);margin:0 0 12px}
.nk-std-card ul,.nk-std-card ol{list-style:none;margin:0;padding:0}
.nk-std-card li,.nk-std-card li span{font-family:Nunito,"Segoe UI",Arial,sans-serif!important}.nk-std-card li{font-size:clamp(13.2px,2.024cqw,15.84px);font-weight:400;line-height:1.30;overflow-wrap:anywhere}
.nk-std-method li{display:grid;grid-template-columns:minmax(0,clamp(2.5rem,8cqw,3.5rem)) minmax(0,1fr);column-gap:clamp(8px,1.2cqw,12px);align-items:start}
.nk-std-ingredients{min-width:0;overflow-x:auto}
.nk-std-ingredients ul{display:table;width:100%;table-layout:auto;border-collapse:collapse;--nk-ingredient-row-pad:7px}
.nk-std-ingredients li{display:table-row}
.nk-std-ingredients li>span{display:table-cell;vertical-align:top;padding-block:var(--nk-ingredient-row-pad);border-bottom:1px solid var(--nk-line)}
.nk-std-ingredients li>.nk-std-amount{width:1%;min-width:clamp(2.5rem,8cqw,3.5rem);padding-inline-end:clamp(8px,1.2cqw,12px);white-space:nowrap;overflow-wrap:normal;word-break:normal}
.nk-std-ingredients li>span:last-child{width:99%;white-space:normal;overflow-wrap:anywhere;word-break:normal}
.nk-std-method li{margin-bottom:clamp(12px,2cqw,22px)}
.nk-std-amount,.nk-std-num{color:var(--nk-orange);font-variant-numeric:tabular-nums;text-align:end;min-width:0;overflow-wrap:anywhere}
.nk-std-amount{font-weight:700}.nk-std-num{font-weight:500}
.nk-std-ingredients li>span:last-child,.nk-std-method li>span:last-child{min-width:0;text-align:start;overflow-wrap:anywhere}
.nk-std-amount:empty{visibility:visible}
.nk-std-serving,.nk-std-extra{border-top:1px solid var(--nk-line);margin-top:14px;padding:12px 0}.nk-std-serving h2{text-align:start;font-size:clamp(14px,2.4cqw,20px);margin:0 0 5px}.nk-std-serving p{font-size:clamp(12px,2cqw,15px);line-height:1.4;margin:0}.nk-std-extra{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.nk-std-extra .nk-std-stat:only-child{grid-column:1/-1}.nk-std-extra .nk-std-stat{align-items:flex-start;text-align:start;flex-direction:row}.nk-std-extra .nk-std-stat strong{font-size:clamp(12px,2cqw,15px);font-weight:600}.nk-std-extra .nk-std-stat small{font-size:clamp(9px,1.32cqw,13.2px)}.nk-std-source{border-top:1px solid var(--nk-line);padding:12px 0;color:var(--nk-muted);font-size:clamp(10.56px,1.496cqw,15.84px);overflow-wrap:anywhere}
.nk-std-source summary{cursor:pointer;font-weight:600;color:var(--nk-green);min-height:28px;line-height:28px}.nk-std-source summary:focus-visible{outline:2px solid var(--nk-green);outline-offset:3px}.nk-std-source-links{padding-top:8px;line-height:1.45}.nk-std-source a{color:var(--nk-green)}
.nk-std-footer{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:5px;flex:0 0 auto;background:var(--nk-bg);border-top:1px solid var(--nk-line);margin:0 clamp(12px,3.9cqw,42px);padding:7px 0 max(5px,env(safe-area-inset-bottom,0px));font-size:clamp(10px,1.496cqw,13.2px);color:var(--nk-muted)}
.nk-std-brand{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:8px;color:var(--nk-green)}
.nk-std-brand img{width:clamp(24px,3.7cqw,35px);height:auto}
.nk-std-card[dir=rtl] .nk-std-heading,.nk-std-card[dir=rtl] .nk-std-cols{direction:rtl}
@media(max-width:580px){.nk-std-card{width:100%;height:calc(100dvh - var(--nk-header-offset,60px))}.nk-std-fixed{padding-top:9px}.nk-std-photo-zoom{height:clamp(170px,40dvh,350px)}.nk-std-cols{grid-template-columns:1fr;gap:20px}.nk-std-method{border-top:2px solid var(--nk-orange);padding-top:18px}.nk-std-card li{font-size:13.2px}.nk-std-card h2{font-size:20.24px}.nk-std-method li{margin-bottom:13px}.nk-std-stat{gap:4px;flex-direction:column;align-items:center;text-align:center;justify-content:flex-start}.nk-std-stat small{font-size:9px}.nk-std-stats{gap:5px}.nk-std-heading{gap:8px}.nk-std-stats svg{width:17px}.nk-std-scroll{min-height:0}.nk-std-footer{padding:4px 0 max(4px,env(safe-area-inset-bottom,0px));gap:2px}.nk-std-brand{gap:5px}.nk-std-ingredients ul{--nk-ingredient-row-pad:5px}}
@media(max-height:560px){.nk-std-photo-zoom{height:clamp(100px,28dvh,180px)}.nk-std-heading{margin-bottom:6px}.nk-std-card h1{font-size:clamp(15.84px,2.816cqw,28.16px)}.nk-std-stats{padding:5px 0}.nk-std-fixed{padding-top:6px}.nk-std-scroll{min-height:0}}
/* Keep one vertical reading scroller on small or short screens; desktop remains unchanged. */
@media(max-width:580px),(max-height:560px){
 .nk-std-card>.nk-std-body{display:block;flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior:contain}
 .nk-std-body>.nk-std-scroll{overflow:visible;mask-image:none;-webkit-mask-image:none;scrollbar-gutter:auto}
}
@media print{.nk-std-card>.nk-std-body{display:contents;overflow:visible}.nk-std-card{height:auto;max-height:none;overflow:visible}.nk-std-scroll{overflow:visible;mask-image:none;-webkit-mask-image:none}.nk-std-photo-zoom{height:auto}.nk-std-photo-zoom summary{height:auto}.nk-std-photo-zoom summary::after{display:none}.nk-std-food{height:auto;max-height:470px}}
.nk-std-preview .nk-std-card>.nk-std-body{display:contents;overflow:visible}.nk-std-preview .nk-std-card{height:auto;max-height:none;overflow:visible}.nk-std-preview .nk-std-scroll{overflow:visible;mask-image:none;-webkit-mask-image:none}.nk-std-preview .nk-std-photo-zoom{height:auto;aspect-ratio:1.45;max-height:none}.nk-std-preview .nk-std-photo-zoom[open] summary{max-height:100dvh}
`;
export function buildStandardCard({raw,localized,lang,photo,flag,assetBase,countryLabel}) {
 const l=CARD_LABELS[lang];if(!l)throw Error("Unsupported language");
 const logo=absoluteAsset("/standard-card-logo.png",assetBase);
 const image=absoluteAsset(photo,assetBase);if(!image||!logo)throw Error("Recipe photo unavailable");
 const flagUrl=absoluteAsset(flag,assetBase);
 const title=clean(raw.originalTitle||raw.originalName||raw.adminTitleTr||raw.title);
 const subtitle=localized.title===title?"":localized.title;
 const country=[countryLabel,clean(raw.region||raw.relatedCountryRegion),clean(localized.category||localized.dishType)].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(" · ");
 const resting=displayDuration(raw.passiveTimeText,l);
 const stats=[{label:l[0],value:servings(raw.servings,l),icon:0},{label:l[1],value:displayDuration(raw.prepTimeText||raw.prepTime,l),icon:1},{label:l[2],value:displayDuration(raw.cookTimeText||raw.cookTime,l),icon:2},{label:DIFFICULTY_LABELS[lang][0],value:displayDifficulty(raw.difficulty,lang),icon:4}].map(({label,value,icon})=>'<div class="nk-std-stat">'+icons[icon]+'<div><small>'+esc(label)+'</small><strong>'+esc(value||"—")+'</strong>'+(icon===1&&resting?'<small class="nk-std-rest">'+esc(l[3]+": "+resting)+'</small>':"")+'</div></div>').join("");
 const ingredientList=localized.ingredients.map(v=>{const [amount,name]=splitIngredient(v,lang);return '<li><span class="nk-std-amount"'+(amount?'':' aria-hidden="true"')+'>'+esc(amount)+'</span><span>'+esc(name)+'</span></li>'}).join("");
 const instructions=localized.steps.map((v,i)=>'<li><span class="nk-std-num">'+String(i+1).padStart(2,"0")+'</span><span>'+esc(v)+'</span></li>').join("");
 const source=clean(raw.sourceUrl||raw.verificationSource);
 const links=[...new Set((source.match(/https?:\/\/[^\s<>]+?(?=https?:\/\/|\s|$)/gi)||[]).map(v=>absoluteAsset(v,assetBase)).filter(Boolean).filter(v=>!/^https?:\/\/(?:[^/]+\.)?niliskitchen\.com(?:[/:?#]|$)/i.test(v)))];
 const plain=lang==="tr"&&!links.length&&!/^https?:\/\//i.test(source)&&!/^(?:Nili[’\x27]s Kitchen|Nili[’\x27]s Kitchen AI)$/i.test(source)?source:"";
 const sourceHTML=links.length||plain?'<details class="nk-std-source"><summary>'+esc(l[6])+'</summary><div class="nk-std-source-links">'+(links.length?links.map(url=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(url)+'</a>').join('<br>'):esc(plain))+'</div></details>':"";
 return '<style>'+STANDARD_CARD_CSS+'</style><article class="nk-std-card" lang="'+esc(lang)+'" dir="'+(lang==="ar"?"rtl":"ltr")+'"><div class="nk-std-body"><header class="nk-std-fixed"><div class="nk-std-heading"><div><div class="nk-std-country">'+(flagUrl?'<img src="'+esc(flagUrl)+'" alt="">':'')+'<span>'+esc(country)+'</span></div><h1>'+esc(title)+'</h1>'+(subtitle?'<p class="nk-std-sub">'+esc(subtitle)+'</p>':'')+'</div><img class="nk-std-logo" src="'+esc(logo)+'" alt="Nili’s Kitchen"></div><details class="nk-std-photo-zoom"><summary aria-label="'+esc({tr:"Yemek fotoğrafını aç veya kapat",en:"Expand or close food photo",de:"Foto öffnen oder schließen",fr:"Agrandir ou fermer la photo",es:"Ampliar o cerrar foto",pt:"Ampliar ou fechar foto",ru:"Увеличить или закрыть фото",ar:"تكبير الصورة أو إغلاقها",ja:"料理写真を拡大または閉じる",zh:"放大或关闭菜品照片"}[lang])+'"><img class="nk-std-food" src="'+esc(image)+'" alt="'+esc(title)+'"></summary></details><div class="nk-std-stats">'+stats+'</div></header><div class="nk-std-scroll"><div class="nk-std-cols"><section class="nk-std-ingredients"><h2>'+esc(l[4])+'</h2><ul>'+ingredientList+'</ul></section><section class="nk-std-method"><h2>'+esc(l[5])+'</h2><ol>'+instructions+'</ol></section></div>'+renderExtraCardInfo(raw,localized,lang,l)+sourceHTML+'</div></div><footer class="nk-std-footer"><div class="nk-std-brand"><img src="'+esc(logo)+'" alt=""><strong>NILI’S KITCHEN</strong><span>· '+esc(l[7])+'</span></div><span>© '+new Date().getFullYear()+' · '+esc(l[8])+'</span></footer></article>';
}

export function mountStandardCardRoutes(app,{readRecipes,writeRecipes,localize,mapRecipe,recipeSteps,validate,assetBase,resolvePhoto,resolveFlag,provider,resolveMetadata=raw=>raw,enabled=()=>true}){
 const previews=new Map();
 const find=(id,list=readRecipes())=>list.find(r=>String(r.id)===String(id).replace(/^nili-/,"")&&r.status==="approved"&&r.publishEnabled!==false&&!r.archived&&!r.deleted);
 const failure=(res,status,error)=>res.status(status).json({success:false,error});
 const make=async(raw,lang)=>{
  const mapped=mapRecipe(raw),photo=resolvePhoto(raw,mapped);
  if(!photo)throw Error("Published recipe photo unavailable");
  const saved=raw.standardCardLanguages?.[lang];
  if(["pilot","generated"].includes(saved?.translationSource)){
   const v=checkedPilotTranslation(raw,lang,saved,validate),origin=resolveFlag(raw,v,lang),enriched=resolveMetadata(raw);
   const html=buildStandardCard({raw:{...enriched,region:v.region,relatedCountryRegion:v.region},localized:v,lang,photo,flag:origin.flag,countryLabel:origin.label,assetBase});
   return {html,revision:fullRevision(enriched,photo),semanticRevision:semanticRevision(raw),translationRevision:translationRevision(v),pilotRecord:saved};
  }
  const loc=await localize(mapped,lang);
  const lines=readyTranslation({raw,localized:loc,lang,recipeSteps,validate,provider:provider()});
  const origin=resolveFlag(raw,loc,lang);
  const enriched=resolveMetadata(raw);
  const html=buildStandardCard({raw:enriched,localized:{...lines,category:loc.category||loc.dishType},lang,photo,flag:origin.flag,countryLabel:origin.label,assetBase});
  return {html,revision:fullRevision(enriched,photo),semanticRevision:semanticRevision(raw),translationRevision:translationRevision(lines)};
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
  if(!raw||fullRevision(resolveMetadata(raw),resolvePhoto(raw,mapRecipe(raw)))!==preview.revision)return failure(res,409,"Recipe or photo changed; preview again");
  raw.standardCardLanguages={...(raw.standardCardLanguages||{}),[lang]:{...(preview.pilotRecord||{}),version:STANDARD_CARD_VERSION,approvedAt:new Date().toISOString(),semanticRevision:preview.semanticRevision,translationRevision:preview.translationRevision}};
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
