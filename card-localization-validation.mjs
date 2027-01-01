// Shared curated vocabulary for generation and QA. Turkish is the source language.
const LANGUAGE_ORDER = ["en","de","fr","es","pt","ru","ar","ja","zh"];
const localized = values => Object.fromEntries(LANGUAGE_ORDER.map((lang,i)=>[lang,values[i]]));
const ASHURE_WHEAT = {
  name:"aşurelik buğday",
  source:/aşurelik\s+buğday/iu,
  preferred:localized(["hulled wheat","geschälter Weizen","blé mondé","trigo descascarillado","trigo descascado","очищенная пшеница","قمح مقشور","脱皮小麦","去皮小麦"]),
  targets:{
    en:/wheat berr|(?:hulled|peeled|pearled)\s+wheat/i,
    de:/weizenkörner|weizenkorn|geschält\w*\s+weizen/iu,
    fr:/grains? de blé|blé\s+mondé|blé\s+pelé/iu,
    es:/granos? de trigo|trigo\s+(?:descascarillado|pelado)/iu,
    pt:/grãos? de trigo|trigo\s+descascado/iu,
    ru:/(?:з[её]р(?:на?|ен)\s+пшениц|пшеничн\S*\s+з[её]р[её]?н|очищенн\S*\s+пшениц)/iu,
    ar:/حبوب\s+(?:ال)?قمح|(?:ال)?قمح\s+(?:ال)?مقشور/u,
    ja:/小麦粒|脱皮小麦|皮むき小麦/u,
    zh:/小麦粒|去皮小麦|脱皮小麦|去皮小麥/u
  }
};
// A tortilla is a prepared bread, not a separate ingredient of loose flour.
const TORTILLA_ALTERNATIVE = {
  name:"un veya mısır tortilla",
  source:/un\s+veya\s+mısır\s+tortilla/iu,
  preferred:localized(["flour or corn tortillas","Weizen- oder Maistortillas","tortillas de blé ou de maïs","tortillas de harina o de maíz","tortilhas de trigo ou de milho","пшеничных или кукурузных тортильяс","تورتيلا القمح أو الذرة","小麦粉またはトウモロコシのトルティーヤ","小麦或玉米墨西哥薄饼"]),
  components:{
    en:[/\b(?:flour|wheat)\b/i,/\bcorn\b/i,/\bor\b/i,/\btortillas?\b/i],
    de:[/weizen|mehl/iu,/mais/iu,/\boder\b/iu,/tortillas?/iu],
    fr:[/blé|farine/iu,/maïs/iu,/\bou\b/iu,/tortillas?/iu],
    es:[/harina|trigo/iu,/maíz/iu,/\bo\b/iu,/tortillas?/iu],
    pt:[/farinha|trigo/iu,/milho/iu,/\bou\b/iu,/tortilhas?/iu],
    ru:[/пшенич|пшениц|мук/iu,/кукуруз/iu,/или|либо/iu,/тортиль|тортил/iu],
    ar:[/قمح|دقيق/u,/ذرة/u,/أو/u,/تورتيلا|تورتيل/u],
    ja:[/小麦/u,/トウモロコシ|とうもろこし|コーン/u,/または|又は|もしくは|か/u,/トルティーヤ/u],
    zh:[/小麦|小麥|面粉|麵粉/u,/玉米/u,/或/u,/薄饼|薄餅|卷饼|捲餅|饼皮|餅皮|托蒂亚|托蒂亞/u]
  }
};
const tortillaAlternativeLine = /^(?:\d+(?:[.,/−-]\d+)?\s*(?:adet\s+)?)?un\s+veya\s+mısır\s+tortilla(?:lar)?[. ]*$/iu;
// Only these source-aligned culinary names may be retained verbatim in Latin
// languages. Do not exempt surrounding Turkish prose or arbitrary admin terms.
const NAMES = [
  ["lavaş", /lava[şs]h?/iu, ["lavash","Lawasch","lavash","lavash","lavash","лаваш","لافاش","ラヴァシュ","拉瓦什"]],
  ["mantı", /mant[ıi]/iu, ["manti (dumplings)","Mantı","mantı (raviolis turcs)","mantı","mantı","манты","مانتي","マントゥ","曼特饺子"]],
  ["pide", /pide/iu, ["pide","Pide","pide","pide","pide","пиде","بيدا","ピデ","皮德饼"]],
  ["Döner Kebab", /d[öo]ner\s+keba[bp]/iu, ["Döner Kebab","Döner Kebab","döner kebab","döner kebab","döner kebab","дёнер-кебаб","دونر كباب","ドネルケバブ","土耳其旋转烤肉"]],
  ["İskender Kebap", /[İIıi]skender\s+keba[bp]/iu, ["İskender Kebap","İskender Kebap","İskender kebap","İskender kebap","İskender kebap","искандер-кебаб","إسكندر كباب","イスケンデルケバブ","伊斯肯德尔烤肉"]],
  ["yufka", /yufka/iu, ["yufka","Yufka","yufka","yufka","yufka","юфка","يوفكا","ユフカ","尤夫卡薄饼"]],
  ["isot", /[İIıi]sot/iu, ["Urfa pepper","Urfa-Chili","piment d’Urfa","chile de Urfa","pimenta de Urfa","перец Урфа","فلفل أورفا","ウルファ唐辛子","乌尔法辣椒"]],
  ["tarhana", /tarhana/iu, ["tarhana","Tarhana","tarhana","tarhana","tarhana","тархана","ترهانا","タルハナ","塔尔哈纳"]],
  ["mahlep", /mahlep/iu, ["mahlab","Mahleb","mahlab","mahlab","mahlab","махлеб","محلب","マハレブ","马哈利布"]],
  ["za'atar", /za['’]?atar|zaatar/iu, ["za’atar","Za’atar","za’atar","za’atar","za’atar","заатар","زعتر","ザータル","扎塔尔"]],
  ["labne", /labne[h]?/iu, ["labneh","Labneh","labneh","labneh","labneh","лабне","لبنة","ラブネ","拉布内"]],
  ["tahin", /tahin[i]?/iu, ["tahini","Tahini","tahini","tahini","tahine","тахини","طحينة","タヒニ","芝麻酱"]],
  ["sumak", /sumak/iu, ["sumac","Sumach","sumac","sumac","sumagre","сумах","سماق","スマック","漆树香料"]],
  ["tel kadayıf", /tel\s+kadayıf|kataifi/iu, ["kataifi pastry","Fadenteig (Kadayif)","pâte kataifi","masa kataifi","massa kataifi","тесто катаифи","عجينة كنافة","カダイフ生地","卡达伊夫细丝面团"]],
  ["nar ekşisi", /nar\s+ekşisi/iu, ["pomegranate molasses","Granatapfelsirup","mélasse de grenade","melaza de granada","melado de romã","гранатовая меласса","دبس الرمان","ザクロモラセス","石榴糖浆"]],
  ["kaymak", /kaymak/iu, ["kaymak (clotted cream)","Kaymak","kaymak (crème épaisse)","kaymak (nata espesa)","kaymak (nata espessa)","каймак","قيمر","カイマク","凯马克奶油"]],
  ["freekeh", /freekeh|firik/iu, ["freekeh","Freekeh","freekeh","freekeh","freekeh","фрике","فريكة","フリーカ","弗里克青麦"]],
  ["gochujang", /gochujang/iu, ["gochujang","Gochujang","gochujang","gochujang","gochujang","кочхуджан","غوتشوجانغ","コチュジャン","韩式辣椒酱"]],
  ["miso", /miso/iu, ["miso","Miso","miso","miso","missô","мисо","ميسو","味噌","味噌"]],
  ["masa harina", /masa\s+harina/iu, ["masa harina","Masa Harina","masa harina","masa harina","masa harina","маса харина","ماسا هارينا","マサアリーナ","碱化玉米粉"]]
].map(([name,source,values])=>({name,source,preferred:localized(values)}));
// Original dish names are identities, not untranslated prose. Preserve only
// catalogued names that occur in the corresponding source line (inflections
// are allowed in the Turkish source, but never erased from target prose).
const DISH_NAMES = [
  ["Cağ Kebabı",/cağ[\s-]+keba(?:b[ıi]|p)/iu],
  ["Analı Kızlı",/anal[ıi][\s-]+k[ıi]zl[ıi]/iu],
  ["Bozbaş",/bozbaş/iu],
  ["İzmir Köfte",/[İIıi]zmir[\s-]+köfte(?:si)?/iu],
  ["Harput Köftesi",/harput\s+köfte(?:si)?/iu],
  ["Tandır Kebabı",/tand[ıi]r\s+keba(?:b[ıi]|p)/iu],
  ["Acem Pilavı",/acem\s+pilav[ıi]/iu],
  ["İç Pilav",/[İIıi]ç\s+pilav[ıi]?/iu],
  ["Kulak Çorbası",/kulak\s+çorbas[ıi]/iu],
  ["Arabaşı",/arabaş[ıi]/iu],
  ["Lor Dolması",/lor\s+dolmas[ıi]/iu],
  ["Şıhıl Mahşi",/ş[ıi]h[ıi]l\s+mahş[ıi]/iu],
  ["Dolanger",/dolanger/iu],
  ["Salade Niçoise",/salade\s+niçoise/iu],
  ["Petits Farcis Niçois",/petits\s+farcis\s+niçois/iu],
  ["Königsberger Klopse",/königsberger\s+klopse/iu],
  ["Grünkohl mit Pinkel",/grünkohl\s+mit\s+pinkel/iu],
  ["Tiroler Gröstl",/tiroler\s+gröstl/iu],
].map(([name,source])=>({name,source,preferred:Object.fromEntries(LANGUAGE_ORDER.slice(0,5).map(lang=>[lang,name]))}));
const PRODUCT_NAMES = [
  ["köfte",/köfte/iu,["köfte (meatballs)","Köfte","köfte (boulettes)","köfte (albóndigas)","köfte (almôndegas)","кёфте","كفتة","キョフテ","科夫特肉丸"]],
  ["tandır",/tand[ıi]r/iu,["tandır (traditional oven)","Tandır","tandır (four traditionnel)","tandır (horno tradicional)","tandır (forno tradicional)","тандыр","تنور","タンドゥル","坦杜尔烤炉"]],
  ["cağ",/cağ/iu,["cağ (skewer)","Cağ-Spieß","broche cağ","brocheta cağ","espeto cağ","джаг","جاغ","ジャー串","烤肉串"]],
  ["pastırma",/past[ıi]rma/iu,["pastırma","Pastırma","pastırma","pastırma","pastırma","пастырма","بسطرمة","パストゥルマ","帕斯特尔马"]],
  ["sucuk",/sucuk/iu,["sucuk","Sucuk","sucuk","sucuk","sucuk","суджук","سجق","スジュク","苏朱克香肠"]],
  ["kaşar",/kaşar/iu,["kaşar cheese","Kaşar-Käse","fromage kaşar","queso kaşar","queijo kaşar","сыр кашар","جبن كاشار","カシャルチーズ","卡沙尔奶酪"]],
  ["şerbet",/şerbet/iu,["syrup","Sirup","sirop","almíbar","calda","сироп","قطر","シロップ","糖浆"]],
].map(([name,source,values])=>({name,source,preferred:localized(values)}));
// Established place names are protected as identities, never as whole
// sentences. Only the exact name in the aligned source line can be retained.
// Include Turkish province/region spellings with Turkish letters; plain
// ASCII names do not cause the Turkish-character heuristic to reject them.
const PLACE_NAMES=[
  "Türkiye","İstanbul","İzmir","Elazığ","Kahramanmaraş","Afyonkarahisar","Ağrı","Adıyaman","Aydın","Balıkesir","Bilecik","Bingöl","Bitlis","Çanakkale","Çankırı","Çorum","Denizli","Diyarbakır","Düzce","Eskişehir","Gümüşhane","Hakkâri","Iğdır","İçel","Kırıkkale","Kırklareli","Kırşehir","Kütahya","Muğla","Muş","Nevşehir","Niğde","Şanlıurfa","Şırnak","Tekirdağ","Uşak","Karadeniz","Güneydoğu Anadolu","Doğu Anadolu","İç Anadolu"
].map(name=>({name,place:true,source:new RegExp(name.replace(/[İIıi]/g,"[İIıi]").replace(/ /g,"\\s+"),"u"),preferred:Object.fromEntries(LANGUAGE_ORDER.slice(0,5).map(lang=>[lang,name]))}));
PLACE_NAMES.push({name:"Şeki",place:true,source:/Ş[əe]k[İIıi]/u,preferred:Object.fromEntries(LANGUAGE_ORDER.slice(0,5).map(lang=>[lang,"Şeki"]))});
PLACE_NAMES.find(r=>r.name==="Türkiye").preferred=localized(["Türkiye","Türkei","Turquie","Turquía","Turquia","Турция","تركيا","トルコ","土耳其"]);
const PUL_BIBER={name:"pul biber",source:/pul\s+biber/iu,preferred:localized(["red pepper flakes","Pul Biber (Chiliflocken)","flocons de piment","copos de chile","flocos de pimenta","хлопья красного перца","رقائق الفلفل الأحمر","唐辛子フレーク","辣椒碎"]),retainLanguages:["de"]};
const KNOWN_NAMES=[...NAMES,...DISH_NAMES,...PRODUCT_NAMES,...PLACE_NAMES,PUL_BIBER];
// Boundaries respect Unicode letters; common attached Turkish inflections
// are recognized in source only, not removed from untranslated target prose.
const sourceNamePattern = rule => new RegExp("(?<![\\p{L}\\p{N}])(?:"+rule.source.source+")(?:['’]?(?:lar|ler|ları|leri|larını|lerini|ların|lerin|lara|lere|larda|lerde|lardan|lerden|la|le|dan|den|tan|ten|da|de|ta|te|a|e|ı|i|u|ü|yı|yi|yu|yü|ın|in|un|ün|nı|ni|nu|nü|na|ne|nda|nde|ndan|nden|nın|nin|nun|nün|yla|yle))?(?![\\p{L}\\p{N}])",rule.place?"u":"iu");
const retainedNamePattern = rule => new RegExp("(?<![\\p{L}\\p{N}])(?:"+rule.source.source+")(?![\\p{L}\\p{N}])","giu");

export function culinaryGuidance(src,lang) {
  if(!LANGUAGE_ORDER.includes(lang))return [];
  const lines=[src.title,...(src.ingredients||[]),...(src.steps||[])].map(v=>String(v||"").normalize("NFKC"));
  return [ASHURE_WHEAT,TORTILLA_ALTERNATIVE,...KNOWN_NAMES].filter(rule=>rule.preferred[lang]&&lines.some(line=>sourceNamePattern(rule).test(line)))
    .map(rule=>({source:rule.name,target:rule.preferred[lang]}));
}

// A specific observed mixed-script spelling is a typographical error, not
// a cultural name exemption. Fix only the matching source and Russian title,
// before hashing or validating a candidate. All other fields stay untouched.
export function normalizeCulinaryCandidate(source,candidate,lang){
  if(lang!=="ru"||typeof candidate?.title!=="string"||!/^anal[ıi][\s-]+k[ıi]zl[ıi]$/iu.test(String(source?.title||source?.adminTitleTr||"").trim()))return candidate;
  const title=candidate.title.replace(/(?<![\p{L}])Аналı[\s-]+кызлы(?![\p{L}])/gu,"Аналы кызлы");
  return title===candidate.title?candidate:{...candidate,title};
}

function sourceIngredientTexts(value) {
  const raw = value.adminIngredientsTr || value.ingredients || [];
  return (Array.isArray(raw) ? raw : String(raw).split(/\r?\n|;+/))
    .map(item => String(item?.original || item?.name || item || "").trim())
    .filter(Boolean);
}

// Parse numbered instructions at whole-number boundaries. Respect numbered
// lines first; only infer inline numbering in monotonically increasing order.
// This avoids treating the "0." inside "10." as a second step.
export function splitInstructionText(value) {
  const lines = String(value ?? "").replace(/\\n/g,"\n").split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const head = /^(\d{1,3})[.)]\s+/;
  const numbered = lines.map(line=>line.match(head));
  const out=[];
  for(let i=0;i<lines.length;i++){
    const line=lines[i],first=numbered[i];
    if(!first){out.push(line);continue;}
    let point=first[0].length,expected=Number(first[1])+1;
    const next=numbered.slice(i+1).find(Boolean);
    const upper=next?Number(next[1]):Infinity;
    const candidates=[...line.matchAll(/(?<!\S)(\d{1,3})[.)]\s+/g)];
    while(expected<upper){
      const matches=candidates.filter(c=>c.index>=point&&Number(c[1])===expected);
      if(!matches.length)break;
      // A marker directly following a sentence boundary is less ambiguous
      // than a numeral embedded in the preceding text.
      const marker=matches.find(c=>/[.!?;。！？]\s*$/.test(line.slice(point,c.index)))||matches[0];
      const body=line.slice(point,marker.index).trim();
      if(!body)break;
      out.push(body);
      point=marker.index+marker[0].length;expected++;
    }
    const last=line.slice(point).trim();if(last)out.push(last);
  }
  return out;
}

function sourceStepTexts(value) {
  const raw = value.adminInstructionsTr || value.instructions || "";
  return Array.isArray(raw) ? raw.map(item=>String(item?.step || item || '').trim()).filter(Boolean) : splitInstructionText(raw);
}

export function validateCardLocalization({ source, localizedRecipe, targetLang, localizedIngredients, localizedSteps }) {
  const issues = [];
  const sourceIngredients = sourceIngredientTexts(source);
// NK_GERMAN_KADAYIF_1
function normalizeGermanKadayif(source,translated,lang) {
  if(lang!=='de') return translated;
  const original=String(source).match(/^\s*(\d+(?:[.,]\d+)?)\s*g\s+tel\s+kadayıf\s*$/iu);
  const candidate=String(translated).match(/^\s*(\d+(?:[.,]\d+)?)\s*g\s+tel\s+kadayıf\s*\(shredded pastry\)\s*$/iu);
  if(!original || !candidate || original[1].replace(',','.')!==candidate[1].replace(',','.')) return translated;
  return `${candidate[1]} g Fadenteig (Kadayif)`;
}
  localizedIngredients.forEach((text,index) => { localizedIngredients[index]=normalizeGermanKadayif(sourceIngredients[index],text,targetLang); });
  const sourceSteps = sourceStepTexts(source);
  const normalized = value => String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("tr-TR");
  const hasLetters = value => /\p{L}/u.test(String(value || ""));
  const targetScripts = {
    ar:/[\u0600-\u06ff]/u,
    ru:/[\u0400-\u04ff]/u,
    ja:/[\u3040-\u30ff\u3400-\u9fff]/u,
    zh:/[\u3400-\u9fff]/u
  };
  const turkishLeak = /(?:[ğıİş]|\b(?:adet|yemek kaşığı|çay kaşığı|su bardağı|tatlı kaşığı|soğan|sarımsak|tereyağı|zeytinyağı|karabiber|kekik|kırmızı biber|pul biber|yumurta|patlıcan|domates|maydanoz|yoğurt|peynir|buğday|aşurelik|asma yaprağı|üzüm yaprağı|pirinç|mercimek|nohut|fasulye|kıyma|tavuk|karides|mantar|şeker|tuz)\b)/iu;
  // Some protected product names are legitimately retained in translations.
  // Do not mistake their Turkish characters for an untranslated whole line.
  const withoutProtectedCulinaryNames = (value,sourceLine="",title=false) => stripSourceCulinaryNames(value,sourceLine,targetLang)
    .replace(/\(\s*Tel\s+Kadayıf\s*\)/giu, name => targetLang === "de" && /\bFadenteig\b/iu.test(String(value)) && sourceIngredients.some(item => /tel\s+kadayıf/iu.test(item)) ? "" : name);
  const sourceTurkishMarker = /(?:[çğıöşü]|\b(?:adet|yemek kaşığı|çay kaşığı|su bardağı|tatlı kaşığı|soğan|sarımsak|tereyağı|zeytinyağı|karabiber|kekik|kırmızı biber|pul biber|yumurta|patlıcan|domates|maydanoz|yoğurt|peynir|buğday|aşurelik|asma yaprağı|üzüm yaprağı|pirinç|mercimek|nohut|fasulye|kıyma|tavuk|karides|mantar|şeker|tuz|un)\b)/iu;
  const titleTurkishMarker = /(?:[ğıİş]|(?<![\p{L}])(?:çorba(?:sı)?|sütlü|güveç|köfte(?:si)?|kebap|pilav(?:ı)?|dolma(?:sı)?|yemek|yemeği|tatlı(?:sı)?|salata(?:sı)?|yoğurt|peynir|etli|sebzeli|tavuk|mercimek|sarımsak|tereyağı)(?![\p{L}]))/iu;
  const englishLeakByTarget = {
    de:/\b(?:flour|tablespoons?|teaspoons?|cups?|onions?|garlic|water|black pepper|red pepper|eggs?|sugar)\b/i,
    fr:/\b(?:flour|tablespoons?|teaspoons?|cups?|onions?|garlic|water|black pepper|red pepper|eggs?)\b/i,
    es:/\b(?:flour|tablespoons?|teaspoons?|cups?|onions?|garlic|water|black pepper|red pepper|eggs?|butter)\b/i,
    pt:/\b(?:flour|tablespoons?|teaspoons?|cups?|onions?|garlic|water|black pepper|red pepper|eggs?|butter)\b/i
  };
  const requiredTerms = {
    flour:{source:/\b(?:un|unu)\b/iu,targets:{en:/\bflour\b/i,de:/mehl\b/i,fr:/\bfarine\b/i,es:/\bharina\b/i,pt:/\bfarinha\b/i,ru:/мук/iu,ar:/دقيق/u,ja:/粉/u,zh:/面粉|麦粉/u}},
    bulgur:{source:/\bbulgur\b/iu,targets:{en:/\bbulgur\b/i,de:/\bbulgur\b/i,fr:/\bboulgour\b/i,es:/\bbulgur\b/i,pt:/\bbulgur|trigo para quibe/i,ru:/булгур/iu,ar:/برغل/u,ja:/ブルグル/u,zh:/碎小麦|布格麦/u}},
    allspice:{source:/\byenibahar\b/iu,targets:{en:/\ballspice\b/i,de:/\bpiment\b/i,fr:/piment de la jamaïque/i,es:/pimienta de jamaica/i,pt:/pimenta[- ]da[- ]jamaica/i,ru:/душист.*пер/iu,ar:/(?:ال)?بهار\s+(?:ال)?حلو|(?:فلفل|بهار)\s+(?:ال)?[إأا]فرنجي/u,ja:/オールスパイス/u,zh:/多香果|牙买加胡椒/u}},
    ashureWheat:{source:ASHURE_WHEAT.source,targets:ASHURE_WHEAT.targets},
    grapeLeaves:{source:/(?:asma|üzüm)\s+yapra(?:ğı|kları?)/iu,targets:{en:/grape leaves?/i,de:/weinblätter|weinblatt/iu,fr:/feuilles? de vigne/iu,es:/hojas?\s+de\s+(?:parra|vid)\b|hojas?\s+de\s+[^.;\n]+?\s+(?:o|y)\s+(?:de\s+)?(?:parra|vid)\b/iu,pt:/folhas? de videira/iu,ru:/виноградн.*листь/iu,ar:/أوراق العنب/u,ja:/ブドウの葉/u,zh:/葡萄叶/u}}
  };
  const inventedMeat = {
    en:/\b(?:lamb|beef|pork|chicken)\b/i,de:/\b(?:lamm|rind|schwein|huhn|hähnchen)\b/i,
    fr:/\b(?:agneau|bœuf|boeuf|porc|poulet)\b/i,es:/\b(?:cordero|ternera|cerdo|pollo)\b/i,
    pt:/\b(?:cordeiro|bovina?|boi|porco|frango)\b/i,ru:/(?:баранин|говядин|свинин|куриц)/iu,
    ar:/(?:خروف|ضأن|بقر|دجاج|خنزير)/u,ja:/(?:(?<!グ)ラム|羊肉|牛肉|豚肉|鶏肉)/u,zh:/(?:羊肉|牛肉|猪肉|雞肉|鸡肉)/u
  };
  if (!localizedRecipe || localizedRecipe._localizedLang !== targetLang || localizedRecipe._detailsLocalized !== true) {
    issues.push("localization metadata mismatch");
  }
  if (localizedIngredients.length !== sourceIngredients.length) {
    issues.push(`ingredient count mismatch (${sourceIngredients.length}/${localizedIngredients.length})`);
  }
  if (sourceSteps.length > 1 && localizedSteps.length < sourceSteps.length) {
    issues.push(`step count decreased (${sourceSteps.length}/${localizedSteps.length})`);
  }
  if (targetLang !== "tr") {
    const localizedTitle = String(localizedRecipe?.title || "").trim();
    const sourceTitle = String(source.adminTitleTr || source.title || "").trim();
    if (!localizedTitle) issues.push("localized title is empty");
    if (sourceTitle && normalized(localizedTitle) === normalized(sourceTitle) && (["de","fr","es","pt"].includes(targetLang)?titleTurkishMarker:sourceTurkishMarker).test(stripSourceCulinaryNames(sourceTitle,sourceTitle,targetLang))) issues.push("title was not translated");
    const descriptiveTitle = sourceTitle ? localizedTitle.replace(sourceTitle, "").trim() : localizedTitle;
    const titleForLeakCheck = hasLetters(descriptiveTitle) ? descriptiveTitle : localizedTitle;
    if (turkishLeak.test(withoutProtectedCulinaryNames(titleForLeakCheck,sourceTitle,true))) issues.push("title contains Turkish text");
    if (targetScripts[targetLang] && !targetScripts[targetLang].test(localizedTitle)) issues.push(`title is not in ${targetLang} script`);
    localizedIngredients.forEach((text, index) => {
      const sourceText = sourceIngredients[index] || "";
      if (!String(text).trim()) issues.push(`ingredient ${index + 1} is empty`);
      if (sourceText && normalized(text) === normalized(sourceText) && hasLetters(sourceText) && sourceTurkishMarker.test(stripSourceCulinaryNames(sourceText,sourceText,targetLang))) issues.push(`ingredient ${index + 1} was not translated`);
      if (turkishLeak.test(withoutProtectedCulinaryNames(text,sourceText))) issues.push(`ingredient ${index + 1} contains Turkish text`);
      if (hasLetters(text) && targetScripts[targetLang] && !targetScripts[targetLang].test(String(text))) issues.push(`ingredient ${index + 1} is not in ${targetLang} script`);
      if (englishLeakByTarget[targetLang]?.test(String(text))) issues.push(`ingredient ${index + 1} contains English text`);
      Object.entries(requiredTerms).forEach(([term,rule]) => {
      if(term === "flour" && tortillaAlternativeLine.test(sourceText.trim())) {
        const components=TORTILLA_ALTERNATIVE.components[targetLang];
        if(components && !components.every(pattern=>pattern.test(String(text)))) issues.push(`ingredient ${index+1} mistranslates flour-or-corn tortillas`);
        return;
      }
      if(term === "flour" && breadcrumbRule(sourceText,targetLang)) {
        if(!breadcrumbRule(sourceText,targetLang).test(String(text))) issues.push(`ingredient ${index+1} mistranslates breadcrumbs`);
        return;
      }
        if (term === "flour" && cornFlourRule(sourceText,targetLang)) {
          if (!cornFlourRule(sourceText,targetLang).test(String(text))) issues.push(`ingredient ${index + 1} mistranslates corn flour/meal`);
          return;
        }
        if (term === "flour" && targetLang === "zh" && chineseSpecialFlour(sourceText)) {
          if (!chineseSpecialFlour(sourceText).test(String(text))) issues.push(`ingredient ${index + 1} mistranslates ${/nohut/iu.test(sourceText) ? "chickpea flour" : "flour type"}`);
          return;
        }
        if(term==="grapeLeaves" && targetLang==="es" && /lahana\s*\/\s*pazı\s*\/\s*taro\s+yaprağı\s+veya\s+asma\s+yaprağı/iu.test(sourceText)) {
          if(![/\b(?:col|repollo)\b/iu,/\bacelga\b/iu,/\btaro\b/iu,/\b(?:vid|parra)\b/iu,/\bo\b/iu].every(p=>p.test(String(text))))issues.push(`ingredient ${index+1} mistranslates grapeLeaves alternatives`);
          return;
        }
        if(rule.source.test(sourceText) && rule.targets[targetLang] && !rule.targets[targetLang].test(String(text))) issues.push(`ingredient ${index + 1} mistranslates ${term}`);
      });
    });
    localizedSteps.forEach((text, index) => {
      if (!String(text).trim()) issues.push(`step ${index + 1} is empty`);
      const original=sourceSteps[index]||"";
      if (turkishLeak.test(withoutProtectedCulinaryNames(text,original)) || /\bservis\s+edin\b/iu.test(String(text))) issues.push(`step ${index + 1} contains Turkish text`);
      if (targetScripts[targetLang] && !targetScripts[targetLang].test(String(text))) issues.push(`step ${index + 1} is not in ${targetLang} script`);
    });
    const sourceWhole=[source.adminTitleTr,source.title,source.adminIngredientsTr,source.ingredients,source.adminInstructionsTr,source.instructions].join(" ").toLocaleLowerCase("tr-TR");
    const fields=[
      [sourceTitle,String(localizedRecipe?.title||"")],
      ...localizedIngredients.map((line,i)=>[sourceIngredients[i],line]),
      ...localizedSteps.map((line,i)=>[sourceSteps[i],line])
    ];
    const sourceNamesSpecificMeat=/\b(?:kuzu|koyun|dana|sığır|tavuk|hindi|domuz)\b/iu.test(sourceWhole);
    if(!sourceNamesSpecificMeat){
      for(let i=0;i<fields.length;i++){
        const [original,line]=fields[i];
        let checked=stripConventionalBaconMeat(i===0?(sourceIngredients.find(isConventionalBacon)||sourceTitle):original,line,targetLang);
        checked=stripKnownNonMeat(original,checked,sourceTitle,targetLang);
        // A named roast-beef ingredient is explicit source evidence for beef;
        // do not permit a different meat or infer beef from a dish alone.
        if(/(?<![\p{L}])(?:roast[ -]?beef|rozbif|beef)(?![\p{L}])/iu.test(String(original||""))){
          const beef={en:/\bbeef\b/gi,zh:/牛肉/gu,ja:/牛肉/gu,de:/\bRind(?:fleisch)?\b/gi,fr:/bœuf|boeuf/gi,es:/ternera/gi,pt:/bovina?|boi/gi,ru:/говядин\S*/giu,ar:/لحم\s+(?:ال)?بقر/u}[targetLang];
          if(beef)checked=checked.replace(beef,"");
        }
        // Chivo is goat. Chinese 山羊肉 contains the substring 羊肉;
        // recognize explicit goat evidence, not generic lamb or an unrelated species.
        const goatEvidence=s=>/(?<![\p{L}])(?:keçi(?:nin)?|chivo|goat)(?![\p{L}])/iu.test(String(s||""));
        if(targetLang==="zh"&&(goatEvidence(original)||(goatEvidence(sourceTitle)&&/(?<![\p{L}])et(?:i|ini|in|le|ler|leri)?(?![\p{L}])/iu.test(String(original||"")))))checked=checked.replace(/山羊肉/gu,"");
        if(targetLang==="ja"&&/\brom\b/iu.test(String(original||"")))checked=checked.replace(/ラム(?!肉)(?:酒|エッセンス|フレーバー)?/gu,"");
        const matched=checked.match(inventedMeat[targetLang] || /(?!) /);
        if(matched){
          const field=i===0?"title":i<=localizedIngredients.length?"ingredient "+i:"step "+(i-localizedIngredients.length);
          issues.push("translation invents a meat type ["+matched[0]+"] ("+field+") [source: "+String(original||"").slice(0,120)+"; translated: "+String(line||"").slice(0,120)+"]");
          break;
        }
      }
    }
    // A localized CJK title may legitimately retain an internationally known
    // romanized dish name (for example Yum Woon Sen) beside its CJK description.
    // Line 114 already guarantees that the target script itself is present.
  }
  if (localizedIngredients.some(text => /(?:\\n|undefined|null|\[object Object\])/i.test(String(text)))) issues.push("ingredient output contains broken text");
  if (localizedSteps.some(text => /(?:\\n|undefined|null|\[object Object\])/i.test(String(text)))) issues.push("step output contains broken text");
  // NK_CARD_VALIDATOR_DIAGNOSTICS_1
  if (issues.length) {
    const clean = value => String(value || "").replace(/[\r\n]+/g, " ").slice(0, 180);
    for(let i=0;i<issues.length;i++) {
      const match=issues[i].match(/^ingredient (\d+)(?: contains Turkish text| mistranslates)/);
      if(match) {
        const index=Number(match[1])-1;
        issues[i]+=" [source: "+clean(sourceIngredients[index])+"; translated: "+clean(localizedIngredients[index])+"]";
      } else {
        const step=issues[i].match(/^step (\d+) contains Turkish text/);
        if(step){const index=Number(step[1])-1;issues[i]+=" [source: "+clean(sourceSteps[index])+"; translated: "+clean(localizedSteps[index])+"]";}
        else if(/^title (?:contains Turkish text|was not translated)/.test(issues[i]))issues[i]+=" [source: "+clean(source.adminTitleTr||source.title)+"; translated: "+clean(localizedRecipe?.title)+"]";
      }
    }
  }
  if (issues.length) throw new Error(`Card localization validation failed: ${[...new Set(issues)].slice(0, 12).join("; ")}`);
}


export function translationIssues(source, candidate, lang) {
  try {
    validateCardLocalization({
      source: { title: source.title, ingredients: source.ingredients, instructions: source.steps.join('\n') },
      localizedRecipe: { title: candidate.title, _localizedLang: lang, _detailsLocalized: true },
      targetLang: lang,
      localizedIngredients: candidate.ingredients,
      localizedSteps: candidate.steps
    });
    return [];
  } catch (error) { return [error.message]; }
}

export function chineseSpecialFlour(source) {
  if (/egusi\s*\/\s*kabak\s+çekirdeği\s+unu?/iu.test(source))
    return /(?=.*(?:埃古西|埃古斯|埃古锡|埃古西瓜|西非甜瓜)籽)(?=.*南瓜籽粉)(?=.*(?:[／/]|或))/u;
  if (/kabak\s+çekirdeği\s+unu?/iu.test(source)) return /南瓜籽粉|南瓜子粉/u;
  if (/pirinç\s+unu?/iu.test(source)) return /(?<![玉糯])米粉|大米粉|粘米粉|籼米粉|秈米粉/u;

  if (/nohut\s+unu?/iu.test(source)) return /鹰嘴豆粉|鷹嘴豆粉/u;
  if (/mısır\s+unu?/iu.test(source)) return /玉米(?:面|粉)/u;
  if (/badem\s+unu?/iu.test(source)) return /杏仁粉/u;
  return null;
}

export function recipeSteps(recipe) {
  const structured=(recipe.analyzedInstructions || []).flatMap(block=>Array.isArray(block.steps) ? block.steps : [])
    .map(step=>String(step.step || '').trim()).filter(Boolean);
  if(structured.length) return structured;
  const steps=(Array.isArray(recipe.steps) ? recipe.steps : []).map(step=>String(step.step || step || '').trim()).filter(Boolean);
  if(steps.length) return steps;
  return splitInstructionText(recipe.instructions || recipe.adminInstructionsTr || '');
}

export function cachedTranslationValid(source,cached,lang) {
  if(!cached || cached._localizedLang!==lang || cached._detailsLocalized!==true) return false;
  const ingredientArray=[cached.extendedIngredients,cached.usedIngredients,cached.ingredients].find(items=>Array.isArray(items) && items.length) || [];
  // Match the renderer's actual consumption: structured instructions, then text.
  const steps=recipeSteps({...cached,steps:undefined});
  // Discard only caches with the proven numbering artifact and a changed count.
  // Other legacy localization behavior is unchanged.
  const sourceSteps=sourceStepTexts(source);
  if(sourceSteps.length&&steps.length!==sourceSteps.length&&steps.some(step=>/^\p{N}+$/u.test(step))&&!sourceSteps.some(step=>/^\p{N}+$/u.test(step)))return false;
  return translationIssues(source,{
    title:cached.title,
    ingredients:ingredientArray.map(item=>String(item?.original || item?.name || item || '').trim()).filter(Boolean),
    steps
  },lang).length===0;
}

// NK_WHEAT_KADAYIF_1

// NK_BREADCRUMB_VALIDATION_1
function breadcrumbRule(source,lang) {
  if(!/galeta\s+unu?/iu.test(String(source))) return null;
  return {en:/\bbread\s*crumbs?\b|\bpanko\b/iu,de:/paniermehl|semmelbrösel|brotbrösel|panko/iu,fr:/chapelure|miettes\s+de\s+pain/iu,es:/pan\s+rallado/iu,pt:/farinha\s+de\s+rosca|pão\s+ralado/iu,ru:/панировочн\S*\s+сухар/iu,ar:/بقسماط|فتات الخبز|خبز مطحون/u,ja:/パン粉/u,zh:/面包屑|面包糠|麵包屑|麵包糠/u}[lang] || null;
}

// Cornmeal is a legitimate translation of mısır unu (especially pre-cooked
// arepa flour); do not force the generic flour token or accept wheat flour.
function cornFlourRule(source,lang) {
  if(!/mısır\s+unu?/iu.test(source)) return null;
  return {
    en:/\b(?:corn[ -]?meal|corn[ -]?flour|maize[ -]+(?:meal|flour))\b/iu,
    de:/mais(?:mehl|grieß|griess)/iu,
    fr:/(?:farine|semoule)\s+de\s+maïs/iu,
    es:/harina\s+(?:(?:fina|gruesa|precocida|pre-cocida|integral|amarilla|blanca)\s+)*de\s+maíz/iu,
    pt:/farinha\s+de\s+milho|fubá/iu,
    ru:/кукурузн\S*\s+(?:мук\S*|круп\S*)/iu,
    ar:/دقيق\s+(?:ال)?ذرة|طحين\s+(?:ال)?ذرة/iu,
    ja:/コーン(?:ミール|フラワー)|とうもろこし(?:の)?粉|トウモロコシ(?:の)?粉/iu,
    zh:/玉米(?:面|麵|粉)/u
  }[lang]||null;
}

// Plain bacon/jambon conventionally names a cured pork product. Only permit
// its explicit meat word when directly part of a translated bacon/ham phrase
// and the aligned source line actually refers to bacon or jambon.
function isConventionalBacon(source) {
  const line=String(source||"");
  return /(?<![\p{L}])(?:bacon|jambon)(?:u|un|a|la|ları|larını|dan)?(?![\p{L}])/iu.test(line)&&!/(?:hindi|tavuk|dana|sığır|kuzu|koyun|bitkisel|vegan|vejetaryen)/iu.test(line);
}
function stripConventionalBaconMeat(source,translated,lang) {
  const line=String(translated||"");
  if(!isConventionalBacon(source))return line;
  const patterns={
    en:/\b(?:pork (?:bacon|ham)|(?:bacon|ham) (?:made )?from pork|cured pork belly)\b/giu,
    de:/Schweine(?:speck|schinken)/giu,
    fr:/\b(?:lard|jambon|bacon) de porc\b/giu,
    es:/\b(?:tocino|panceta|jamón|beicon|bacon) de cerdo\b/giu,
    pt:/\b(?:bacon|presunto|toucinho) de porco\b/giu,
    ru:/свин\S*\s+(?:грудинк\S*|бекон\S*|ветчин\S*)/giu,
    ar:/لحم\s+(?:ال)?خنزير\s+(?:ال)?(?:مقدد|مدخن|مملح)|(?:بيكون|باكون|جامبون)\s+(?:من\s+)?لحم\s+(?:ال)?خنزير/gu,
    ja:/豚肉(?:の)?(?:ベーコン|ハム)/gu,
    zh:/[猪豬]肉(?:培根|火腿)|(?:培根|火腿)[（(][猪豬]肉[)）]/gu
  };
  return patterns[lang]?line.replace(patterns[lang],""):line;
}

function stripKnownNonMeat(source,translated,sourceTitle,lang) {
  let out=String(translated||"").normalize("NFKC");
  if(lang!=="ja")return out;
  const aligned=String(source||"");
  // Only whole established words/food names; ラム肉 and standalone ラム
  // still trigger, even in recipes whose original name contains ラム.
  out=out.replace(/グ[\s・]*ラム/gu,"");
  if(/ガラム[\s・]*マサラ/u.test(out))out=out.replace(/ガラム[\s・]*マサラ/gu,"");
  if(/clam|midye|istiridye|deniz\s+kabuğu|kum\s+midyesi/iu.test(aligned)||/clam\s+chowder/iu.test(sourceTitle))
    out=out.replace(/クラム(?:チャウダー)?/gu,"");
  if(/mercanköşk|marjoram/iu.test(aligned))out=out.replace(/マジョラム/gu,"");
  if(/ekmek|galeta/iu.test(aligned))out=out.replace(/パン(?:の)?クラム/gu,"");
  if(/flam[m]?kuchen/iu.test(aligned)||/flam[m]?kuchen/iu.test(sourceTitle))
    out=out.replace(/フラムクーヘン/gu,"");
  if(/brambor[áa]k/iu.test(aligned)||/brambor[áa]k/iu.test(sourceTitle))
    out=out.replace(/ブラムボラ(?:ー)?キ(?:ー)?/gu,"");
  return out;
}

// Preserve names rather than interpreting their Turkish spelling as prose.
// The exception is restricted to a name present in the aligned source field.
function stripSourceCulinaryNames(value,sourceLine,lang) {
  let out=String(value||"");const source=String(sourceLine||"");
  for(const rule of KNOWN_NAMES){
    if(rule.name!=="nar ekşisi" && (!rule.retainLanguages||rule.retainLanguages.includes(lang)) && sourceNamePattern(rule).test(source))out=out.replace(retainedNamePattern(rule),"");
  }
  return out;
}
