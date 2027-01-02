// Derived from the deployed standard-card country resolver. Use exact ISO identities; omit ambiguous regions.
const standardFlagRules = [
  ["tr",/turkiye|turkey|turk mutfagi|osmanli|anadolu|gaziantep|hatay/],["us",/\babd\b|united states|amerika|louisiana|new england|florida/],
  ["de",/almanya|alman mutfagi|germany|bavyera|berlin/],["ar",/arjantin|argentina/],["al",/arnavut|albania/],
  ["au",/avustralya|australia/],["at",/avusturya|austria/],["az",/azerbaycan|azerbaijan/],["bb",/barbados/],["by",/belarus/],["be",/belcika|belgium/],
  ["gb-wls",/galler|wales/],["gb",/birlesik krallik|ingiltere|ingiliz|britanya|united kingdom|england|cornwall/],
  ["bo",/bolivya|bolivia/],["ba",/bosna|bosnia/],["br",/brezilya|brazil/],["dz",/cezayir|algeria/],
  ["cz",/cek mutfagi|czech/],["cn",/cin|china|chinese|kanton|pekin|sichuan|sanghay|shanghai|shaanxi|jiangsu/],
  ["dk",/danimarka|denmark/],["do",/dominik|dominican/],["ec",/ekvador|ecuador/],["sv",/el salvador/],
  ["id",/endonezya|indonesia/],["ee",/estonya|estonia/],["et",/etiyopya|ethiopia/],["ma",/fas|morocco|marakes|magrip/],
  ["ph",/filipin|philippin/],["ps",/filistin|palestin/],["fi",/finlandiya|finland|karelya/],["fr",/fransa|fransiz|france|french|provence|burgonya|lorraine|normandiya|bretonya|bretanya|alsace|lyon|nice|savoie|auvergne/],
  ["gh",/gana|ghana/],["gy",/guyana/],["za",/guney afrika|south africa/],["ge",/gurcistan|georgia|kafkasya/],
  ["ht",/haiti/],["hr",/hirvat|croatia/],["in",/hindistan|hint mutfagi|india|pencap|punjab|kesmir|kashmir|mumbai/],
  ["nl",/hollanda|netherlands/],["hn",/honduras/],["hk",/hong kong/],["iq",/irak|iraq/],["ir",/iran/],
  ["ie",/irlanda|ireland/],["il",/israil|israel/],["se",/isvec|sweden/],["ch",/isvicre|switzerland/],
  ["it",/italya|italyan|italy|sicilya|sicily|toscana|roma|napoli|floransa|ligurya|lombardiya|piyemonte|milano/],
  ["es",/ispanya|ispanyol|spain|spanish|bask/],["is",/izlanda|iceland/],["jm",/jamaika|jamaica/],["jp",/japon|japan|osaka/],["ca",/kanada|canada|quebec/],
  ["co",/kolombiya|colombia/],["kr",/kore|korea/],["cr",/kosta rika|costa rica/],["cu",/kuba|cuba/],
  ["la",/laos/],["lv",/letonya|latvia/],["lt",/litvanya|lithuania/],["hu",/macar|hungary/],["my",/malezya|malaysia/],
  ["mx",/meksika|mexico/],["eg",/misir|egypt/],["mg",/madagaskar|madagascar/],["mm",/myanmar/],["np",/nepal/],["ng",/nijerya|nigeria/],
  ["ni",/nikaragua|nicaragua/],["no",/norvec|norway/],["pa",/panama/],["py",/paraguay/],["pe",/peru/],
  ["pl",/polonya|poland/],["pt",/portekiz|portugal|porto/],["pr",/porto riko|puerto rico/],["ro",/romanya|romania/],
  ["ru",/rusya|russia|sibirya/],["sn",/senegal/],["rs",/sirp|serbia/],["sg",/singapur|singapore/],
  ["sk",/slovak/],["lk",/sri lanka/],["sr",/surinam/],["sy",/suriye|syria|halep/],["cl",/sili|chile/],
  ["th",/tayland|tay mutfagi|thailand|thai/],["tw",/tayvan|taiwan/],["tt",/trinidad/],["tn",/tunus|tunisia/],
  ["ua",/ukrayna|ukraine/],["uy",/uruguay/],["jo",/urdun|jordan/],["ve",/venezuela/],["vn",/vietnam/],
  ["ye",/yemen/],["nz",/yeni zelanda|new zealand|maori/],["gr",/yunan|greece|greek|girit|santorini/],
  ["arab",/levant|orta dogu|middle east|korfez|arab/],["eu",/balkan|avrupa|europe|iskandinav/],
  ["un",/bati afrika|guney asya|guneydogu asya|orta asya|dogu ve guneydogu asya|and bolgesi/]
];
const canonicalPriorityCountryLabels = {
  turkey:{tr:"Türkiye",en:"Türkiye",de:"Türkei",fr:"Turquie",es:"Turquía",pt:"Turquia",ru:"Турция",ar:"تركيا",ja:"トルコ",zh:"土耳其"},
  italy:{tr:"İtalya",en:"Italy",de:"Italien",fr:"Italie",es:"Italia",pt:"Itália",ru:"Италия",ar:"إيطاليا",ja:"イタリア",zh:"意大利"},
  mexico:{tr:"Meksika",en:"Mexico",de:"Mexiko",fr:"Mexique",es:"México",pt:"México",ru:"Мексика",ar:"المكسيك",ja:"メキシコ",zh:"墨西哥"},
  india:{tr:"Hindistan",en:"India",de:"Indien",fr:"Inde",es:"India",pt:"Índia",ru:"Индия",ar:"الهند",ja:"インド",zh:"印度"},
  china:{tr:"Çin",en:"China",de:"China",fr:"Chine",es:"China",pt:"China",ru:"Китай",ar:"الصين",ja:"中国",zh:"中国"},
  japan:{tr:"Japonya",en:"Japan",de:"Japan",fr:"Japon",es:"Japón",pt:"Japão",ru:"Япония",ar:"اليابان",ja:"日本",zh:"日本"},
  france:{tr:"Fransa",en:"France",de:"Frankreich",fr:"France",es:"Francia",pt:"França",ru:"Франция",ar:"فرنسا",ja:"フランス",zh:"法国"},
  greece:{tr:"Yunanistan",en:"Greece",de:"Griechenland",fr:"Grèce",es:"Grecia",pt:"Grécia",ru:"Греция",ar:"اليونان",ja:"ギリシャ",zh:"希腊"},
  thailand:{tr:"Tayland",en:"Thailand",de:"Thailand",fr:"Thaïlande",es:"Tailandia",pt:"Tailândia",ru:"Таиланд",ar:"تايلاند",ja:"タイ",zh:"泰国"},
  usa:{tr:"ABD",en:"USA",de:"USA",fr:"États-Unis",es:"EE. UU.",pt:"EUA",ru:"США",ar:"أمريكا",ja:"アメリカ",zh:"美国"}
};
const canonicalPriorityCountryKeys={tr:"turkey",it:"italy",mx:"mexico",in:"india",cn:"china",jp:"japan",fr:"france",gr:"greece",th:"thailand",us:"usa"};
// ISO 3166-1 alpha-2 codes; labels come from the server's locale data.
const canonicalIsoCodes=new Set("ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw xk".split(" "));
let canonicalCountryExactNames;
function countryIdentityText(value){return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/ı/g,"i").trim();}
function exactCountryCode(value){
 if(!canonicalCountryExactNames){
  canonicalCountryExactNames=new Map();
  for(const lang of ["tr","en"]){
   const display=new Intl.DisplayNames([lang],{type:"region",fallback:"none"});
   for(const code of canonicalIsoCodes){
    const name=countryIdentityText(display.of(code.toUpperCase()));
    if(name)canonicalCountryExactNames.set(name,canonicalCountryExactNames.has(name)&&canonicalCountryExactNames.get(name)!==code?"":code);
   }
  }
 }
 return canonicalCountryExactNames.get(value)||"";
}
export function canonicalCountryCode(raw) {
  const explicit=String(raw.countryCode||raw.countryIso2||raw._countryCode||"").toLowerCase();
  if(canonicalIsoCodes.has(explicit))return explicit;
  const identity=countryIdentityText(raw.country||raw.cuisine||raw._flagOrigin);
  // Prefer a recognized primary country over words in a region descriptor.
  const primary=identity.split(/[·/,]/)[0].trim();
  const iso=exactCountryCode(primary);if(iso)return iso;
  const aliases={tr:/^(?:turkiye|turkey|turkish|turkish cuisine|turk)$/,us:/^(?:usa|us|united states(?: of america)?|abd|american|amerika)$/,it:/^(?:italy|italian|italya)$/,mx:/^(?:mexico|meksika|mexican)$/,in:/^(?:india|indian|hindistan)$/,cn:/^(?:china|chinese|cin)$/,jp:/^(?:japan|japanese|japonya)$/,fr:/^(?:france|french|french cuisine|fransa)$/,gr:/^(?:greece|greek|yunanistan)$/,th:/^(?:thailand|thai|tayland)$/};
  const exact=Object.entries(aliases).find(([,rx])=>rx.test(primary));
  if(exact)return exact[0];
  const segmentMatches=[...new Set(identity.split(/[·/,]/).map(s=>s.trim()).map(s=>exactCountryCode(s)||Object.entries(aliases).find(([,rx])=>rx.test(s))?.[0]).filter(Boolean))];
  if(segmentMatches.length===1)return segmentMatches[0];
  if(segmentMatches.length>1)return "";
  const matches=[...new Set(standardFlagRules.filter(([,rx])=>rx.test(identity)).map(([code])=>code).filter(code=>/^[a-z]{2}$/.test(code)&&!["eu","un"].includes(code)))];
  return matches.length===1?matches[0]:"";
}
export function canonicalCountryName(code,lang){
  if(!code)return "";
  const fixed=canonicalPriorityCountryLabels[canonicalPriorityCountryKeys[code]]?.[lang];
  if(fixed)return fixed;
  try{const label=new Intl.DisplayNames([lang],{type:"region",fallback:"none"}).of(code.toUpperCase());return label||"";}catch{return "";}
}
