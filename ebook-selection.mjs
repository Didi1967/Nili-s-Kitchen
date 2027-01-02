// Lightweight catalogue selection for the personal e-book builder.
// Source records are supplied by the same approved/renderable catalogue as discovery.
export const BOOK_SIZES=Object.freeze([50,100,250,500,750,1000,1500]);
export const BOOK_LANGUAGES=Object.freeze(["tr","en","de","fr","es","pt","ru","ar","ja","zh"]);
const norm=v=>String(v??"").trim().toLocaleLowerCase("tr").normalize("NFKD").replace(/\p{M}/gu,"").replace(/ı/g,"i");
const idOf=r=>String(r?.id||r?.sourceId||"").trim();
const titleOf=r=>norm(r?.title);
const countryOf=r=>norm(r.country||r.cuisine||"other");
const categoryOf=r=>norm(r.category||r.dishType||"other");
export function distinct(pool){
 const ids=new Set(),titles=new Set();
 return (Array.isArray(pool)?pool:[]).filter(r=>{
  const id=idOf(r), title=titleOf(r);
  if(!id||!title||ids.has(id)||titles.has(title))return false;
  ids.add(id);titles.add(title);return true;
 });
}
function aliases(r){return new Set([idOf(r),String(r.sourceId||""),String(r.importRecipeId||"")].filter(Boolean));}
function matchesIds(r,ids){return [...aliases(r)].some(id=>ids.has(id)||ids.has(id.replace(/^nili-/,""))||ids.has("nili-"+id));}
export function recipeSummary(r,lang){
 const stored=r.localizations?.[lang]||{};
 return {id:idOf(r),sourceId:String(r.sourceId||""),title:String(stored.title||r.title||""),image:String(r.image||r.mediaUrl||""),mediaUrl:String(r.mediaUrl||r.image||""),country:String(stored.country||r.country||r.cuisine||""),cuisine:String(stored.cuisine||r.cuisine||r.country||""),category:String(stored.category||r.category||r.dishType||""),dishType:String(stored.dishType||r.dishType||r.category||""),_ebookSummary:true};
}
export function chooseEbookRecipes(pool,{size,preferredIds=[],pinnedIds=[]}={}){
 const eligible=distinct(pool),availableCount=eligible.length;
 const target=size==="full"?availableCount:Number(size);
 if(size!=="full"&&!BOOK_SIZES.includes(target))throw new RangeError("Geçersiz tarif sayısı");
 const fav=new Set(preferredIds.map(String)),pinned=new Set(pinnedIds.map(String));
 const selected=[],used=new Set(),countries=new Map(),categories=new Map();
 const add=r=>{if(!r||used.has(idOf(r))||selected.length>=target)return;used.add(idOf(r));selected.push(r);const c=countryOf(r),t=categoryOf(r);countries.set(c,(countries.get(c)||0)+1);categories.set(t,(categories.get(t)||0)+1)};
 // Preserve deliberate manual choices, then prioritize eligible favorites.
 eligible.filter(r=>matchesIds(r,pinned)).forEach(add);
 eligible.filter(r=>matchesIds(r,fav)).forEach(add);
 if(size==="full"){eligible.forEach(add);return {availableCount,recipes:selected};}
 const remaining=eligible.filter(r=>!used.has(idOf(r))).map(r=>({r,c:countryOf(r),t:categoryOf(r)}));
 // Minimize country representation first, then category representation.
 while(selected.length<target&&remaining.length){
  let best=0,score=[Infinity,Infinity];
  for(let i=0;i<remaining.length;i++){
   const entry=remaining[i],c=countries.get(entry.c)||0,t=categories.get(entry.t)||0;
   if(c<score[0]||(c===score[0]&&t<score[1])){best=i;score=[c,t];if(!c&&!t)break;}
  }
  add(remaining.splice(best,1)[0].r);
 }
 return {availableCount,recipes:selected};
}
export function registerEbookSelectionRoutes(app,{getPool,loadDetail}){
 const allowedLang=lang=>BOOK_LANGUAGES.includes(lang);
 const ids=v=>Array.isArray(v)?v.slice(0,10000).map(x=>String(x).slice(0,180)):[];
 app.post("/ebook-selection",async(req,res)=>{
  try{
   const body=req.body||{},size=String(body.size||""),lang=String(body.lang||"tr").toLowerCase();
   if(!allowedLang(lang)||(size!=="full"&&!BOOK_SIZES.includes(Number(size))))return res.status(400).json({error:"Geçersiz kitap adedi veya dili."});
   const full=size==="full";
   const cuisine=full?"":String(body.cuisine||"").slice(0,120),category=full?"":String(body.category||"").slice(0,120);
   const pool=await getPool({cuisine,category});
   if(body.countOnly===true)return res.json({availableCount:distinct(pool).length});
   const {availableCount,recipes}=chooseEbookRecipes(pool,{size:full?"full":Number(size),preferredIds:ids(body.preferredIds),pinnedIds:ids(body.pinnedIds)});
   if(!recipes.length||(!full&&recipes.length!==Number(size)))return res.status(409).json({availableCount,error:"Bu tercihler için yeterli tarif yok. Tarif adedini azalt veya filtreleri genişlet."});
   return res.json({availableCount,recipes:recipes.map(r=>recipeSummary(r,lang))});
  }catch(error){console.error("EBOOK SELECTION:",error.message);return res.status(500).json({error:"Tarif seçimi şu anda yapılamıyor."});}
 });
 app.post("/ebook-selection/search",async(req,res)=>{
  try{
   const b=req.body||{},lang=String(b.lang||"tr").toLowerCase();
   if(!allowedLang(lang))return res.status(400).json({error:"Geçersiz dil."});
   const offset=Math.max(0,Math.floor(Number(b.offset)||0)),limit=Math.min(30,Math.max(1,Math.floor(Number(b.limit)||30)));
   const pool=distinct(await getPool({query:String(b.query||"").slice(0,160),cuisine:String(b.cuisine||"").slice(0,120),category:String(b.category||"").slice(0,120),storedOnly:b.storedOnly===true}));
   return res.json({recipes:pool.slice(offset,offset+limit).map(r=>recipeSummary(r,lang)),meta:{total:pool.length,hasMore:offset+limit<pool.length}});
  }catch(e){console.error("EBOOK SEARCH:",e.message);return res.status(500).json({error:"Tarifler yüklenemedi."});}
 });
 app.post("/ebook-selection/detail",async(req,res)=>{
  try{
   const id=String(req.body?.id||"").trim(),lang=String(req.body?.lang||"tr").toLowerCase();
   if(!id||id.length>180||!allowedLang(lang))return res.status(400).json({error:"Geçersiz tarif veya dil."});
   const recipe=await loadDetail(id,lang,{storedOnly:req.body?.storedOnly===true});
   if(!recipe)return res.status(404).json({error:"Tarif artık yayında değil."});
   if(recipe._translationUnavailable)return res.status(503).json({error:"Bu tarif seçtiğin dilde henüz hazır değil."});
   return res.json({recipe});
  }catch(error){console.error("EBOOK DETAIL:",error.message);return res.status(503).json({error:"Tarif ayrıntısı yüklenemedi. Tekrar dene."});}
 });
}

// Search only dish names (including original and stored translated names), not
// incidental ingredients or country names. Exact matches rank before prefixes.
export function searchTitleScore(recipe,query){
 const q=norm(query).replace(/[\p{P}\p{S}]+/gu," ").replace(/\s+/g," ").trim();
 if(!q)return String(query||"").trim()?0:1;
 const names=[recipe.title,recipe.originalTitle,recipe.localizedSubtitle,...(Array.isArray(recipe.searchTitles)?recipe.searchTitles:[]),...Object.values(recipe.localizations||{}).flatMap(r=>[r?.title,r?.originalTitle,r?.localizedSubtitle])].map(v=>norm(v).replace(/[\p{P}\p{S}]+/gu," ").replace(/\s+/g," ").trim()).filter(Boolean);
 let best=0;
 for(const title of names){
  if(title===q)return 100;
  if(title.startsWith(q))best=Math.max(best,80);
  else if(title.includes(q))best=Math.max(best,60);
  else if(q.split(" ").every(word=>title.split(" ").some(token=>token.startsWith(word))))best=Math.max(best,40);
 }
 return best;
}
