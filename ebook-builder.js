const IS_LOCAL_PREVIEW = ["127.0.0.1","localhost"].includes(window.location.hostname);
const API_BASE = window.NILI_API_BASE || (IS_LOCAL_PREVIEW ? "http://127.0.0.1:3000" : "https://api.niliskitchen.com");
const APPROVED_CARD_BASE = window.NILI_CARD_BASE || "https://api.niliskitchen.com";
const $=id=>document.getElementById(id);
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const mediaUrl=value=>{const url=String(value||"");return !url?"/logo.jpeg":/^https?:\/\//i.test(url)?url:API_BASE+"/"+url.replace(/^\/+/, "");};
const recipeImage=r=>r?.image||r?.mediaUrl||r?.originalMediaUrl||r?.imageUrl||r?.photo||r?.mediaUrls?.[0]||"";
const idOf=r=>String(r?.id||r?.sourceId||"");
const size=()=>$("bookSize").value;
const targetSize=()=>size()==="full"?Infinity:Number(size());
const mode=()=>document.querySelector('input[name="selectionMode"]:checked').value;
const selectedRecipes=new Map();
let confirmedSelection=null,checkoutEnabled=false;
let visibleRecipes=[],currentOffset=0,hasMore=false,availableCount=null,revision=0,searchRevision=0,selectedPage=0,busy=false,autoReady=false;
const PAGE_SIZE=30,TRAY_SIZE=12;
let favorites=[];
try{favorites=JSON.parse(localStorage.getItem("niliFavorites")||"[]").map(r=>typeof r==="object"?idOf(r):String(r)).filter(Boolean)}catch{}
const dedication=()=>{const name=$("recipientName").value.trim(),message=$("bookMessage").value.trim();return message||name;};
function setDraftStatus(message,tone=""){$("draftStatus").className="draft-status"+(tone?" is-"+tone:"");$("draftStatus").textContent=message;}
async function post(path,body){const response=await fetch(API_BASE+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.error||"Tarifler yüklenemedi");return data;}
function payload(extra={}){return{size:size(),lang:$("bookLanguage").value,cuisine:mode()==="filtered"&&size()!=="full"?$("autoCuisine").value:"",category:mode()==="filtered"&&size()!=="full"?$("autoCategory").value:"",preferredIds:$("preferFavorites").checked?favorites:[],...extra};}
function updateBookSummary(){
 const full=size()==="full",manual=mode()==="manual"&&!full,goal=full?availableCount:targetSize(),n=selectedRecipes.size;
 $("coverTitle").textContent=$("bookTitle").value.trim()||"Benim Tarif Kitabım";$("coverCount").textContent=goal??"Tümü";
 $("coverDedication").textContent=dedication();$("dedicationPreview").hidden=!dedication();
 $("selectionModes").hidden=full;$("fullNote").hidden=!full;$("autoFilters").hidden=full||mode()!=="filtered";$("manualPicker").hidden=!manual;
 $("favoriteOption").hidden=!favorites.length||full;$("selectionSummary").hidden=!autoReady||manual||full;
 $("selectionSummaryText").textContent=n+" tarif seçildi";$("selectedCount").textContent=n;$("targetCount").textContent=goal??"Tümü";
 $("selectionProgress").max=Math.max(1,goal||1);$("selectionProgress").value=n;
 for(const b of $("sizeChoices").querySelectorAll("button")){b.setAttribute("aria-pressed",String(b.dataset.size===size()));b.disabled=busy||(availableCount!==null&&b.dataset.size!=="full"&&Number(b.dataset.size)>availableCount);}
 for(const el of document.querySelectorAll("#selectionModes input,#autoFilters select,#favoriteOption input,#bookLanguage"))el.disabled=busy;
 $("draftButton").disabled=busy||availableCount===null||!availableCount||(!full&&goal>availableCount)||(manual&&n!==goal);
 $("fillRemaining").disabled=busy||availableCount===null||goal>availableCount||n>=goal;
 renderSelectedRecipes();
}
function renderSelectedRecipes(){
 const q=$("selectedQuery").value.trim().toLocaleLowerCase(),all=[...selectedRecipes.values()],list=all.filter(r=>String(r.title||"").toLocaleLowerCase().includes(q));
 const pages=Math.max(1,Math.ceil(list.length/TRAY_SIZE));selectedPage=Math.min(selectedPage,pages-1);$("selectedRecipeTray").hidden=!all.length;
 $("selectedTrayCount").textContent=all.length+" tarif";$("selectedPageLabel").textContent=(selectedPage+1)+" / "+pages;$("selectedPrev").disabled=selectedPage===0;$("selectedNext").disabled=selectedPage>=pages-1;
 $("selectedRecipeList").innerHTML=list.slice(selectedPage*TRAY_SIZE,(selectedPage+1)*TRAY_SIZE).map(r=>`<article class="selected-recipe-item"><img loading="lazy" src="${escapeHtml(mediaUrl(recipeImage(r)))}" alt=""><span>${escapeHtml(r.title)}</span><button type="button" data-remove-recipe="${escapeHtml(idOf(r))}" aria-label="Tarifi çıkar">×</button></article>`).join("");
}
async function refreshCount(){
 const rev=++revision;availableCount=null;$("catalogStatus").textContent="Tarif arşivi kontrol ediliyor…";updateBookSummary();
 try{const data=await post("/ebook-selection",payload({countOnly:true}));if(rev!==revision)return;availableCount=data.availableCount;$("catalogStatus").textContent=availableCount+" uygun tarif var.";}
 catch(e){if(rev!==revision)return;$("catalogStatus").textContent="Arşiv yüklenemedi. Tekrar denemek için seçimi değiştir.";setDraftStatus(e.message,"error");}
 updateBookSummary();
}
async function loadOptions(){try{const r=await fetch(API_BASE+"/world-recipe-options"),data=await r.json();for(const [key,selects] of [["cuisines",["recipeCuisine","autoCuisine"]],["categories",["recipeCategory","autoCategory"]]])for(const item of data[key]||[])for(const id of selects){const o=document.createElement("option");o.value=item.id??item;o.textContent=item.label??item;$(id).append(o);}}catch(e){console.warn("Book options",e);}}
function renderRecipes(){
 $("recipeResults").innerHTML=visibleRecipes.map(r=>{const id=idOf(r),checked=selectedRecipes.has(id);return `<label class="recipe-choice${checked?" is-selected":""}" data-id="${escapeHtml(id)}"><input type="checkbox" ${checked?"checked":""} aria-label="Tarifi seç"><img src="${escapeHtml(mediaUrl(recipeImage(r)))}" alt="" loading="lazy"><section><h3>${escapeHtml(r.title)}</h3><p><b>${escapeHtml(r.country||r.cuisine)}</b><span>${escapeHtml(r.category)}</span></p></section></label>`;}).join("");
 $("loadMore").hidden=!hasMore;$("resultStatus").textContent=visibleRecipes.length+" tarif gösteriliyor · "+selectedRecipes.size+" seçili";
}
async function searchRecipes(reset=true){
 const rev=++searchRevision;if(reset){currentOffset=0;visibleRecipes=[];hasMore=false;} $("loadMore").disabled=true;$("resultStatus").textContent="Tarifler aranıyor…";
 try{const data=await post("/ebook-selection/search",{query:$("recipeQuery").value.trim(),cuisine:$("recipeCuisine").value,category:$("recipeCategory").value,lang:$("bookLanguage").value,limit:PAGE_SIZE,offset:currentOffset});if(rev!==searchRevision)return;const incoming=data.recipes||[];visibleRecipes=[...new Map([...visibleRecipes,...incoming].map(r=>[idOf(r),r])).values()];currentOffset+=incoming.length;hasMore=!!data.meta?.hasMore;renderRecipes();}
 catch(e){if(rev===searchRevision)$("resultStatus").textContent=e.message;}finally{if(rev===searchRevision)$("loadMore").disabled=false;}
}
async function autoSelect(pinned=false){
 const rev=revision;const data=await post("/ebook-selection",payload({pinnedIds:pinned?[...selectedRecipes.keys()]:[]}));if(rev!==revision)throw new Error("Seçim değişti. Tekrar dene.");
 const next=data.recipes||[];if(size()!=="full"&&next.length!==targetSize())throw new Error("Yeterli tarif bulunamadı.");
 selectedRecipes.clear();next.forEach(r=>selectedRecipes.set(idOf(r),r));autoReady=true;updateBookSummary();renderRecipes();return next;
}
function invalidateConfirmation(){confirmedSelection=null;$("orderConfirmation").hidden=true;$("confirmOrder").checked=false;}
function changeSelection({keep=false}={}){invalidateConfirmation();autoReady=false;if(!keep)selectedRecipes.clear();else if(targetSize()!==Infinity&&selectedRecipes.size>targetSize())for(const id of [...selectedRecipes.keys()].slice(targetSize()))selectedRecipes.delete(id);renderRecipes();refreshCount();if(mode()==="manual"&&size()!=="full")searchRecipes(true);}
$("sizeChoices").addEventListener("click",e=>{const b=e.target.closest("[data-size]");if(!b||busy||b.disabled)return;$("bookSize").value=b.dataset.size;changeSelection({keep:mode()==="manual"});});
$("selectionModes").addEventListener("change",()=>changeSelection({keep:mode()==="manual"}));
for(const id of ["autoCuisine","autoCategory"])$(id).addEventListener("change",()=>changeSelection());
$("preferFavorites").addEventListener("change",()=>{if(mode()!=="manual")changeSelection();});
$("editSelection").addEventListener("click",()=>{document.querySelector('[name="selectionMode"][value="manual"]').checked=true;changeSelection({keep:true});});
$("recipeSearchForm").addEventListener("submit",e=>{e.preventDefault();searchRecipes(true);});
for(const id of ["recipeCuisine","recipeCategory"])$(id).addEventListener("change",()=>searchRecipes(true));
$("loadMore").addEventListener("click",()=>searchRecipes(false));
$("recipeResults").addEventListener("change",e=>{const card=e.target.closest("[data-id]");if(!card||busy)return;invalidateConfirmation();const r=visibleRecipes.find(r=>idOf(r)===card.dataset.id);if(e.target.checked&&selectedRecipes.size<targetSize()&&r)selectedRecipes.set(card.dataset.id,r);else if(!e.target.checked)selectedRecipes.delete(card.dataset.id);renderRecipes();updateBookSummary();});
$("selectVisible").addEventListener("click",()=>{if(busy)return;invalidateConfirmation();for(const r of visibleRecipes){if(selectedRecipes.size>=targetSize())break;selectedRecipes.set(idOf(r),r);}renderRecipes();updateBookSummary();});
$("clearSelection").addEventListener("click",()=>{if(busy)return;invalidateConfirmation();selectedRecipes.clear();renderRecipes();updateBookSummary();});
$("selectedRecipeList").addEventListener("click",e=>{const b=e.target.closest("[data-remove-recipe]");if(b&&!busy){invalidateConfirmation();selectedRecipes.delete(b.dataset.removeRecipe);renderRecipes();updateBookSummary();}});
$("selectedQuery").addEventListener("input",()=>{selectedPage=0;renderSelectedRecipes();});$("selectedPrev").addEventListener("click",()=>{selectedPage--;renderSelectedRecipes();});$("selectedNext").addEventListener("click",()=>{selectedPage++;renderSelectedRecipes();});
$("fillRemaining").addEventListener("click",async()=>{if(busy)return;invalidateConfirmation();busy=true;updateBookSummary();try{await autoSelect(true);setDraftStatus("Seçim tamamlandı.","success");}catch(e){setDraftStatus(e.message,"error");}finally{busy=false;updateBookSummary();}});
for(const id of ["bookTitle","recipientName","bookMessage"])$(id).addEventListener("input",()=>{invalidateConfirmation();updateBookSummary();});
$("bookLanguage").addEventListener("change",()=>changeSelection({keep:mode()==="manual"}));
let flipbookPages=[];
let flipbookIndex=0;

const BOOK_COPY={
  tr:{story:"Nili’s Kitchen’a hoş geldiniz",storyText:"Dünyanın farklı mutfaklarından özenle seçilen tarifleri sıcak, anlaşılır ve neşeli bir sofrada buluşturuyoruz.",personal:"Bu kitap sana özel",personalText:"Seçtiğin tarifler, tercih ettiğin dil ve kişisel mesajınla yalnızca senin için hazırlandı.",contents:"İçindekiler",contentsHint:"Tarife gitmek için adına dokun.",thanks:"Birlikte pişirdiğimiz için teşekkürler",thanksText:"Her tarifin sofranıza güzel anılar ve paylaşılacak yeni lezzetler getirmesini dileriz.",copyright:"Bu dijital kitap yalnızca satın alan kişinin kişisel kullanımı içindir. İzinsiz çoğaltılamaz, satılamaz veya dağıtılamaz."},
  en:{story:"Welcome to Nili’s Kitchen",storyText:"We bring carefully selected recipes from world cuisines together around a warm, clear and joyful table.",personal:"This book is made for you",personalText:"Your chosen recipes, language and personal message were brought together especially for you.",contents:"Contents",contentsHint:"Tap a recipe name to open it.",thanks:"Thank you for cooking with us",thanksText:"May every recipe bring beautiful memories and new flavours to your table.",copyright:"This digital book is licensed for the purchaser’s personal use only. It may not be copied, resold or distributed."},
  de:{story:"Willkommen bei Nili’s Kitchen",storyText:"Sorgfältig ausgewählte Rezepte aus aller Welt treffen sich an einem warmen und fröhlichen Tisch.",personal:"Dieses Buch ist für dich",personalText:"Deine Rezepte, deine Sprache und deine persönliche Nachricht wurden nur für dich zusammengestellt.",contents:"Inhalt",contentsHint:"Tippe auf einen Rezeptnamen.",thanks:"Danke, dass du mit uns kochst",thanksText:"Möge jedes Rezept schöne Erinnerungen und neue Aromen an deinen Tisch bringen.",copyright:"Dieses digitale Buch ist nur für den persönlichen Gebrauch des Käufers bestimmt."},
  fr:{story:"Bienvenue chez Nili’s Kitchen",storyText:"Des recettes soigneusement choisies dans les cuisines du monde se retrouvent autour d’une table chaleureuse et joyeuse.",personal:"Ce livre est pour vous",personalText:"Vos recettes, votre langue et votre message ont été réunis spécialement pour vous.",contents:"Sommaire",contentsHint:"Touchez un nom pour ouvrir la recette.",thanks:"Merci de cuisiner avec nous",thanksText:"Que chaque recette apporte de beaux souvenirs et de nouvelles saveurs à votre table.",copyright:"Ce livre numérique est réservé à l’usage personnel de son acheteur."},
  es:{story:"Bienvenido a Nili’s Kitchen",storyText:"Reunimos recetas cuidadosamente elegidas de cocinas del mundo en una mesa cálida y alegre.",personal:"Este libro es para ti",personalText:"Tus recetas, idioma y mensaje personal se reunieron especialmente para ti.",contents:"Contenido",contentsHint:"Toca el nombre para abrir la receta.",thanks:"Gracias por cocinar con nosotros",thanksText:"Que cada receta traiga hermosos recuerdos y nuevos sabores a tu mesa.",copyright:"Este libro digital es solo para uso personal del comprador."},
  pt:{story:"Bem-vindo à Nili’s Kitchen",storyText:"Reunimos receitas escolhidas de cozinhas do mundo numa mesa acolhedora e alegre.",personal:"Este livro é para você",personalText:"Suas receitas, idioma e mensagem foram reunidos especialmente para você.",contents:"Conteúdo",contentsHint:"Toque no nome para abrir a receita.",thanks:"Obrigado por cozinhar conosco",thanksText:"Que cada receita leve boas memórias e novos sabores à sua mesa.",copyright:"Este livro digital destina-se apenas ao uso pessoal do comprador."},
  ru:{story:"Добро пожаловать в Nili’s Kitchen",storyText:"Мы собираем тщательно отобранные рецепты кухонь мира за теплым и радостным столом.",personal:"Эта книга создана для вас",personalText:"Выбранные рецепты, язык и личное послание собраны специально для вас.",contents:"Содержание",contentsHint:"Нажмите на название рецепта.",thanks:"Спасибо, что готовите с нами",thanksText:"Пусть каждый рецепт приносит приятные воспоминания и новые вкусы.",copyright:"Эта цифровая книга предназначена только для личного использования покупателем."},
  ar:{story:"مرحباً بكم في Nili’s Kitchen",storyText:"نجمع وصفات مختارة بعناية من مطابخ العالم حول مائدة دافئة ومبهجة.",personal:"هذا الكتاب صُمم لك",personalText:"وصفاتك ولغتك ورسالتك الشخصية جُمعت خصيصاً لك.",contents:"المحتويات",contentsHint:"اضغط على اسم الوصفة لفتحها.",thanks:"شكراً للطهي معنا",thanksText:"نتمنى أن تضيف كل وصفة ذكريات جميلة ونكهات جديدة إلى مائدتك.",copyright:"هذا الكتاب الرقمي للاستخدام الشخصي للمشتري فقط."},
  ja:{story:"Nili’s Kitchenへようこそ",storyText:"世界の料理から厳選したレシピを、温かく楽しい食卓へお届けします。",personal:"あなたのための一冊",personalText:"選んだレシピ、言語、メッセージで特別に作られました。",contents:"目次",contentsHint:"料理名を押すとレシピへ移動します。",thanks:"一緒に料理してくれてありがとう",thanksText:"すべてのレシピが素敵な思い出と新しい味を届けますように。",copyright:"このデジタルブックは購入者の個人利用に限られます。"},
  zh:{story:"欢迎来到 Nili’s Kitchen",storyText:"我们把来自世界各地的精选食谱带到温暖、快乐的餐桌上。",personal:"这是为你制作的书",personalText:"你选择的食谱、语言和留言被特别整理在这本书中。",contents:"目录",contentsHint:"点击菜名即可打开食谱。",thanks:"感谢与我们一起烹饪",thanksText:"愿每道食谱都为你的餐桌带来美好回忆和全新风味。",copyright:"本数字书仅供购买者个人使用，不得复制、转售或传播。"}
};

function bookCopy(lang){return BOOK_COPY[lang] || BOOK_COPY.en;}

const BOOK_LABELS={
  tr:{servings:"Kişilik",prep:"Hazırlık",cook:"Pişirme",total:"Toplam",difficulty:"Zorluk",ingredients:"Malzemeler",method:"Nasıl yapılır?",tip:"Püf noktası",serving:"Servis önerisi",storage:"Saklama",culture:"Kültür & hikâye",special:"özel tarif",fresh:"Taze Malzemeler · Geleneksel Lezzetler · Mutlu Sofralar",share:"Lezzet, paylaştıkça çoğalır",love:"Sevgiyle pişirilen her yemek daha lezzetlidir"},
  en:{servings:"Servings",prep:"Prep",cook:"Cooking",total:"Total",difficulty:"Difficulty",ingredients:"Ingredients",method:"How to make it",tip:"Chef's tip",serving:"Serving idea",storage:"Storage",culture:"Culture & story",special:"special recipe",fresh:"Fresh Ingredients · Traditional Flavours · Happy Tables",share:"Flavour grows when shared",love:"Every meal tastes better when cooked with love"},
  de:{servings:"Portionen",prep:"Vorbereitung",cook:"Garzeit",total:"Gesamt",difficulty:"Schwierigkeit",ingredients:"Zutaten",method:"Zubereitung",tip:"Küchentipp",serving:"Serviervorschlag",storage:"Aufbewahrung",culture:"Kultur & Geschichte",special:"besonderes Rezept",fresh:"Frische Zutaten · Traditioneller Geschmack · Schöne Tafeln",share:"Geteilter Genuss verbindet",love:"Mit Liebe gekocht schmeckt jedes Gericht besser"},
  fr:{servings:"Portions",prep:"Préparation",cook:"Cuisson",total:"Total",difficulty:"Difficulté",ingredients:"Ingrédients",method:"Préparation",tip:"Astuce",serving:"Suggestion",storage:"Conservation",culture:"Culture & histoire",special:"recette spéciale",fresh:"Ingrédients frais · Saveurs traditionnelles · Belles tables",share:"La saveur grandit en partageant",love:"Chaque plat est meilleur lorsqu'il est cuisiné avec amour"},
  es:{servings:"Porciones",prep:"Preparación",cook:"Cocción",total:"Total",difficulty:"Dificultad",ingredients:"Ingredientes",method:"Preparación",tip:"Consejo",serving:"Sugerencia",storage:"Conservación",culture:"Cultura e historia",special:"receta especial",fresh:"Ingredientes frescos · Sabores tradicionales · Mesas felices",share:"El sabor crece al compartir",love:"Cada plato sabe mejor cuando se cocina con amor"},
  pt:{servings:"Porções",prep:"Preparação",cook:"Cozimento",total:"Total",difficulty:"Dificuldade",ingredients:"Ingredientes",method:"Modo de preparo",tip:"Dica",serving:"Sugestão",storage:"Conservação",culture:"Cultura e história",special:"receita especial",fresh:"Ingredientes frescos · Sabores tradicionais · Mesas felizes",share:"O sabor cresce quando partilhado",love:"Todo prato fica melhor quando é feito com amor"},
  ru:{servings:"Порции",prep:"Подготовка",cook:"Готовка",total:"Всего",difficulty:"Сложность",ingredients:"Ингредиенты",method:"Приготовление",tip:"Совет",serving:"Подача",storage:"Хранение",culture:"Культура и история",special:"особый рецепт",fresh:"Свежие продукты · Традиционные вкусы · Тёплые встречи",share:"Вкус становится ярче, когда им делятся",love:"С любовью приготовленное блюдо всегда вкуснее"},
  ar:{servings:"الحصص",prep:"التحضير",cook:"الطهي",total:"الإجمالي",difficulty:"الصعوبة",ingredients:"المكونات",method:"طريقة التحضير",tip:"نصيحة",serving:"اقتراح التقديم",storage:"الحفظ",culture:"الثقافة والحكاية",special:"وصفة مميزة",fresh:"مكونات طازجة · نكهات أصيلة · موائد سعيدة",share:"النكهة أجمل حين نتشاركها",love:"كل طبق يصبح ألذ حين يُطهى بحب"},
  ja:{servings:"人数",prep:"準備",cook:"調理",total:"合計",difficulty:"難易度",ingredients:"材料",method:"作り方",tip:"コツ",serving:"盛り付け",storage:"保存",culture:"文化と物語",special:"特別なレシピ",fresh:"新鮮な食材 · 伝統の味 · 幸せな食卓",share:"おいしさは分かち合うほど広がる",love:"愛情を込めた料理はもっとおいしい"},
  zh:{servings:"份量",prep:"准备",cook:"烹饪",total:"总计",difficulty:"难度",ingredients:"食材",method:"制作方法",tip:"小贴士",serving:"食用建议",storage:"保存",culture:"文化与故事",special:"特色食谱",fresh:"新鲜食材 · 传统风味 · 幸福餐桌",share:"分享让美味加倍",love:"用爱烹制的每一道菜都更美味"}
};
function bookLabels(lang){return BOOK_LABELS[lang] || BOOK_LABELS.en;}

function approvedCardUrl(recipe,lang){
  const urls=recipe.recipeCardUrls || {};
  const statuses=recipe.recipeCardStatuses || {};
  const chosen=statuses[lang] === "approved" && urls[lang]
    ? urls[lang]
    : statuses.en === "approved" && urls.en
      ? urls.en
      : "";
  if(!chosen) return "";
  if(/^https?:\/\//i.test(chosen)) return chosen;
  return `${APPROVED_CARD_BASE}/${String(chosen).replace(/^\/+/,"")}`;
}

function recipeIngredients(recipe){
  const source=recipe.extendedIngredients || recipe.usedIngredients || [];
  if(Array.isArray(source) && source.length) return source.map(item=>String(item?.original || item?.name || item || "").trim()).filter(Boolean);
  return String(recipe.ingredientsText || recipe.ingredients || "").split(/\r?\n|\s*[;•]\s*/).map(item=>item.trim()).filter(Boolean);
}

function recipeSteps(recipe){
  const analyzed=(recipe.analyzedInstructions || []).flatMap(group=>group?.steps || []).map(item=>String(item?.step || item || "").trim()).filter(Boolean);
  if(analyzed.length) return analyzed;
  if(Array.isArray(recipe.steps) && recipe.steps.length) return recipe.steps.map(item=>String(item?.step || item || "").trim()).filter(Boolean);
  return String(recipe.instructions || "").replace(/\r/g,"").split(/(?:^|\s)\d{1,2}[.)]\s+|\n+/).map(item=>item.trim()).filter(Boolean);
}

function firstRecipeValue(recipe,keys,fallback=""){
  for(const key of keys){
    const value=recipe?.[key];
    if(Array.isArray(value) && value.length) return value.join(", ");
    if(value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return fallback;
}

function compactBookText(value,maxLength=165){
  const text=String(value || "").replace(/\s+/g," ").trim();
  if(text.length<=maxLength) return text;
  const clipped=text.slice(0,maxLength+1).replace(/\s+\S*$/,"").replace(/[,:;\s]+$/,"");
  return `${clipped}.`;
}

function ingredientIcon(value){
  const text=String(value || "").toLocaleLowerCase("tr");
  if(/patlıcan|auberg|eggplant|aubergine|berenjena|berinjela|баклажан|باذنجان|なす|ナス|茄子/.test(text)) return "🍆";
  if(/domates|tomat|tomate|pomodoro|томат|طماطم|トマト|番茄|西红柿/.test(text)) return "🍅";
  if(/biber|pepper|paprika|piment|pimiento|pimentão|перец|فلفل|こしょう|ピーマン|辣椒/.test(text)) return "🌶️";
  if(/soğan|onion|zwiebel|oignon|cebolla|cebola|лук|sarımsak|garlic|knoblauch|ail|ajo|alho|чеснок|بصل|ثوم|玉ねぎ|にんにく|洋葱|大蒜/.test(text)) return "🧅";
  if(/kıyma|beef|lamb|chicken|tavuk|fleisch|rind|lamm|poulet|boeuf|agneau|carne|pollo|frango|говя|баран|куриц|لحم|دجاج|牛肉|羊肉|鶏肉|鸡肉/.test(text)) return "🥩";
  if(/\bsu\b|water|wasser|eau|agua|вода|ماء|水|süt|milk|milch|lait|leche|leite|молок|حليب|牛乳/.test(text)) return "💧";
  if(/yağ|oil|öl|huile|aceite|azeite|масло|زيت|油/.test(text)) return "🫙";
  if(/pirinç|rice|reis|riz|arroz|рис|أرز|米|\bun\b|flour|mehl|farine|harina|farinha|мук|دقيق|小麦粉|面粉/.test(text)) return "🌾";
  if(/maydanoz|fesleğen|herb|dill|petersilie|basilikum|persil|basilic|perejil|albahaca|salsa|manjericão|петруш|базилик|بقدونس|ريحان|パセリ|バジル|香菜|罗勒/.test(text)) return "🌿";
  return "✦";
}

function stepIcon(value){
  const text=String(value || "").toLocaleLowerCase("tr");
  if(/fırın|oven|bake|backofen|four|horno|forno|духов|فرن|オーブン|烤箱/.test(text)) return "▣";
  if(/kızart|tava|kavur|sauté|fry|braten|poêle|frire|freír|fritar|жар|قلي|炒め|揚げ|煎|炒/.test(text)) return "◒";
  if(/doğra|kes|slice|chop|schneid|couper|cortar|нарез|قطع|切る|刻む|切/.test(text)) return "◇";
  if(/karıştır|yoğur|mix|knead|misch|rühr|mélang|mezcl|mistur|перемеш|замес|اخلط|اعجن|混ぜ|こね|搅拌|揉/.test(text)) return "⌁";
  if(/beklet|dinlen|rest|ruh|repos|dejar|descans|repous|остав|отдых|اترك|راحة|休ませ|置く|静置|醒/.test(text)) return "◷";
  return "♨";
}

function factIcon(key){
  return ({servings:"♧",prep:"◷",cook:"♨",total:"◷",difficulty:"♙",cuisine:"⌂"})[key] || "♡";
}

function factValue(key,value,lang){
  const text=String(value || "").trim();
  if(["prep","cook","total"].includes(key) && /^\d+$/.test(text)) return `${text} ${lang==="tr" ? "dk" : "min"}`;
  return key==="difficulty" ? text.toLocaleUpperCase(lang) : text;
}

function bookSubtitle(recipe){
  const title=String(recipe?.title || "").toLocaleLowerCase("tr");
  if(title.includes("karnıyarık")) return "Kıyma Dolgulu Patlıcan";
  return firstRecipeValue(recipe,["originalTitle"],recipe.category || recipe.dishType || "");
}

function bookTitleParts(recipe){
  const title=String(recipe?.title || "Tarif").trim();
  const parts=title.split(/\s+[–—-]\s+/).map(item=>item.trim()).filter(Boolean);
  if(parts.length>1 && (title.length>20 || parts[0].length<=18)){
    return {title:parts.shift(),subtitle:parts.join(" – ")};
  }
  return {title,subtitle:bookSubtitle(recipe)};
}

function renderRecipeSpread(page){
  const recipe=page.recipe;
  const lang=page.lang || $("bookLanguage").value;
  const labels=bookLabels(lang);
  const ingredients=recipeIngredients(recipe);
  const steps=recipeSteps(recipe);
  const dense=ingredients.length+steps.length>20 ? " is-dense" : "";
  const sparse=ingredients.length<=8 ? " is-sparse" : "";
  const titleParts=bookTitleParts(recipe);
  const facts=[
    ["servings",labels.servings,firstRecipeValue(recipe,["servings","servingText"])],
    ["prep",labels.prep,firstRecipeValue(recipe,["prepTimeText","prepTime"])],
    ["cook",labels.cook,firstRecipeValue(recipe,["cookTimeText","cookTime"])],
    ["total",labels.total,firstRecipeValue(recipe,["totalTime","readyInMinutes"])],
    ["difficulty",labels.difficulty,firstRecipeValue(recipe,["difficulty"])]
  ].filter(item=>item[2]);
  const notes=[
    ["Püf noktası",firstRecipeValue(recipe,["tip","tips","editorTip"])],
    ["Servis önerisi",firstRecipeValue(recipe,["servingSuggestion","servingNotes"])],
    ["Saklama",firstRecipeValue(recipe,["storage","storageInstructions"])],
    ["Alternatifler",firstRecipeValue(recipe,["alternatives","substitutions"])],
    ["Kültür ve hikâye",firstRecipeValue(recipe,["culturalNote","cultureStory","ebookIntro","description","seoDescription"])],
    ["Alerjenler",firstRecipeValue(recipe,["allergens"])]
  ].filter(item=>item[1]);
  const noteMap=Object.fromEntries(notes);
  const intro=compactBookText(firstRecipeValue(recipe,["localizedSubtitle","description","seoDescription"],""),105);
  return `<article class="recipe-spread${dense}${sparse}" lang="${escapeHtml(lang)}" dir="ltr">
    <section class="book-leaf recipe-left-page">
      <div class="corner-flourish corner-flourish-left">❧</div>
      <aside class="personal-note">${escapeHtml($("recipientName").value.trim() || "Nili")} ♡</aside>
      <aside class="heritage-note">${escapeHtml(recipe.country || recipe.cuisine || "Nili's Kitchen")}<br>${escapeHtml(recipe.category || labels.special)}</aside>
      <header><span>NILI'S KITCHEN</span><h2>${escapeHtml(titleParts.title)}</h2><em>${escapeHtml(titleParts.subtitle)}</em></header>
      <aside class="photo-side-note">${escapeHtml(intro)}</aside>
      <div class="spread-food-photo"><img src="${escapeHtml(mediaUrl(recipeImage(recipe)))}" alt="${escapeHtml(recipe.title || "Tarif")}" onerror="this.src='/logo.jpeg'"></div>
      <div class="spread-facts">${facts.map(([key,label,value])=>`<span><i>${factIcon(key)}</i><small>${escapeHtml(label)}</small><b>${escapeHtml(factValue(key,value,lang))}</b></span>`).join("")}</div>
      <h3>${escapeHtml(labels.ingredients)} ♡</h3><ul class="spread-ingredients">${ingredients.map(item=>`<li><i>${ingredientIcon(item)}</i><span>${escapeHtml(item)}</span></li>`).join("")}</ul>
      <footer><span>${page.pageNumber || ""}</span><b>${escapeHtml(labels.fresh)} ♡</b></footer>
    </section>
    <section class="book-leaf recipe-right-page">
      <div class="corner-flourish corner-flourish-right">❧</div>
      <header><h2>${escapeHtml(labels.method)} ♡</h2></header>
      <ol class="spread-steps">${steps.map(item=>`<li><b></b><i>${stepIcon(item)}</i><span>${escapeHtml(item)}</span></li>`).join("")}</ol>
      <aside class="love-note">♡ ${escapeHtml(labels.love)} ♡</aside>
      <div class="spread-notes">${[[labels.tip,noteMap["Püf noktası"]],[labels.serving,noteMap["Servis önerisi"]],[labels.storage,noteMap["Saklama"]],[labels.culture,noteMap["Kültür ve hikâye"] || noteMap["Alternatifler"]]].filter(item=>item[1]).map(([label,value],index)=>`<section class="note-${index+1}"><h4>${escapeHtml(label)} ♡</h4><p>${escapeHtml(compactBookText(value,index===3 ? 175 : 145))}</p></section>`).join("")}</div>
      <img class="spread-nili" src="/recipe-posters/nili-character-cheek-hand-alpha-v2.png" alt="Nili">
      <footer><b>${escapeHtml(labels.share)} ♡</b><span>${(page.pageNumber || 0)+1 || ""}</span></footer>
    </section>
  </article>`;
}

function createBookPages(chosen, cover){
  const lang=$("bookLanguage").value;
  const copy=bookCopy(lang);
  const ordered=[...chosen].sort((a,b)=>String(a.title || "").localeCompare(String(b.title || ""),lang,{sensitivity:"base"}));
  const contentsPages=[];
  const chunkSize=10;
  for(let offset=0;offset<ordered.length;offset+=chunkSize){
    contentsPages.push({
      type:"contents",
      part:contentsPages.length+1,
      items:ordered.slice(offset,offset+chunkSize)
    });
  }
  const firstRecipePage=4+(contentsPages.length*2);
  const recipePages=ordered.map((recipe,index)=>({
    type:"recipe",
    recipeId:String(recipe.id || recipe.sourceId || ""),
    title:recipe.title,
    recipe,
    lang,copy,
    pageNumber:firstRecipePage+(index*2)
  }));
  const pages=[cover,{
    type:"intro",
    recipient:$("recipientName").value.trim(),
    message:cover.dedication,
    recipeCount:recipePages.length,
    coverImage:cover.image,
    lang,copy
  },...contentsPages.map(page=>({...page,lang,copy})),...recipePages,
  {type:"colophon",lang,copy,recipient:$("recipientName").value.trim(),pageNumber:firstRecipePage+(recipePages.length*2)},
  {type:"backcover",lang,copy,recipeCount:recipePages.length}];
  const targets=new Map();
  pages.forEach((page,index)=>{ if(page.recipeId) targets.set(page.recipeId,index); });
  pages.filter(page=>page.type==="contents").forEach(page=>{
    page.items=page.items.map(recipe=>{
      const recipeId=String(recipe.id || recipe.sourceId || "");
      const mappedIndex=targets.get(recipeId);
      const recipePage=recipePages.find(item=>item.recipeId===recipeId);
      return {recipeId,title:recipe.title,recipe,target:mappedIndex,pageNumber:recipePage?.pageNumber || ""};
    });
  });
  return pages;
}

function renderIntroSpread(page){
  return `<article class="opening-spread" lang="${escapeHtml(page.lang)}" dir="${page.lang==="ar" ? "rtl" : "ltr"}">
    <section class="opening-leaf opening-story"><div class="opening-frame"></div><i class="opening-heart">♡</i><span>NILI'S KITCHEN</span><h2>${escapeHtml(page.copy.story)}</h2><div class="opening-brush"><b>${escapeHtml(page.copy.storyText)}</b></div><p class="opening-signature">${escapeHtml(page.copy.thanksText)}</p><div class="opening-values"><b>♡ Nili's</b><b>♡ Kitchen</b><b>♡ ${page.recipeCount}</b></div><img class="opening-nili" src="/recipe-posters/nili-character-cheek-hand-alpha-v2.png" alt="Nili"></section>
    <section class="opening-leaf opening-personal personal-dedication-leaf"><h2>${escapeHtml(page.copy.personal)}</h2>${page.message? `<blockquote class="handwritten-dedication">${escapeHtml(page.message)}</blockquote><div class="nili-hand-signature">Nili</div>` : `<p>${escapeHtml(page.copy.personalText)}</p>`}</section>
  </article>`;
}

function renderContentsSpread(page){
  const cards=page.items.map(item=>{
    const recipe=item.recipe || {};
    const meta=[recipe.country || recipe.cuisine,recipe.category || recipe.dishType].filter(Boolean).join(" · ");
    const target=Number.isInteger(item.target) ? item.target : 0;
    const initial=String(item.title || "•").trim().charAt(0).toLocaleUpperCase(page.lang);
    return `<li><button type="button" data-book-page="${target}"><span class="contents-initial">${escapeHtml(initial)}</span><img src="${escapeHtml(mediaUrl(recipeImage(recipe)))}" alt="" onerror="this.src='/logo.jpeg'"><span class="contents-copy"><small>${escapeHtml(meta)}</small><b>${escapeHtml(item.title)}</b></span><i>${escapeHtml(item.pageNumber)}</i></button></li>`;
  }).join("");
  return `<article class="contents-page premium-contents" lang="${escapeHtml(page.lang)}" dir="${page.lang==="ar" ? "rtl" : "ltr"}"><div class="contents-frame"></div><header><span>NILI'S KITCHEN</span><h2>${escapeHtml(page.copy.contents)} ♡</h2><p>${page.part>1 ? `${escapeHtml(page.copy.contents)} · ${page.part}` : escapeHtml(page.copy.contentsHint)}</p></header><ol class="contents-count-${page.items.length}">${cards}</ol><footer>${escapeHtml(page.copy.contentsHint)} ♡</footer></article>`;
}

function renderColophonPage(page){
  return `<article class="colophon-page" lang="${escapeHtml(page.lang)}" dir="${page.lang==="ar" ? "rtl" : "ltr"}">
    <div class="single-page-gold-frame"></div><i class="colophon-heart">♡</i>
    <span class="colophon-brand">NILI'S KITCHEN</span><h2>${escapeHtml(page.copy.thanks)}</h2>
    <div class="colophon-brush"><p>${escapeHtml(page.copy.thanksText)}</p></div>
    <img class="colophon-nili" src="/recipe-posters/nili-character-cheek-hand-alpha-v2.png" alt="Nili">
    <div class="copyright-card"><b>Copyright © ${new Date().getFullYear()} Nili's Kitchen</b><p>${escapeHtml(page.copy.copyright)}</p></div>
    <small>${escapeHtml(page.recipient || "")} · niliskitchen.com · ${page.pageNumber || ""} ♡</small>
  </article>`;
}

function renderBackCover(page){
  return `<article class="back-cover" lang="${escapeHtml(page.lang)}" dir="${page.lang==="ar" ? "rtl" : "ltr"}">
    <div class="single-page-gold-frame"></div><img class="back-cover-logo" src="/logo-transparent.png" alt="Nili's Kitchen">
    <i>♡</i><h2>Nili's Kitchen</h2><p>${escapeHtml(page.copy.storyText)}</p>
    <div class="back-cover-brush">${page.recipeCount} · ${escapeHtml(page.copy.contents)} ♡</div><small>niliskitchen.com</small>
  </article>`;
}

function renderFlipbook(direction="next"){
  const page=flipbookPages[flipbookIndex];
  const holder=$("flipbookPage");
  holder.className=`flipbook-page page-${page.type} turn-${direction}`;
  if(page.type==="sample"){
    holder.replaceChildren();
    const img=new Image();img.alt="Nili’s Kitchen — sample page "+(flipbookIndex+1);img.src=page.image;img.decoding="async";
    img.onerror=()=>{if(flipbookPages[flipbookIndex]===page){holder.textContent="Sayfa yüklenemedi. İleri veya geri giderek tekrar dene.";}};holder.append(img);
    $("previousPage").disabled=flipbookIndex===0;$("nextPage").disabled=flipbookIndex===flipbookPages.length-1;
    $("pageCounter").textContent=(flipbookIndex+1)+" / "+flipbookPages.length;
    for(const offset of [-1,1]){const other=flipbookPages[flipbookIndex+offset];if(other?.type==="sample"){const preload=new Image();preload.src=other.image;}}
    return;
  }
  holder.innerHTML=page.type === "cover"
    ? `<article class="digital-cover nili-book-cover">
        <img class="approved-cover-concept" src="/recipe-posters/ebook-cover-portrait-concept-v1.png" alt="${escapeHtml(page.title)}">
        <div class="book-gold-frame"></div><i class="cover-heart">♡</i>
        <img class="cover-food-image" src="${escapeHtml(page.image)}" alt="">
        <div class="cover-photo-fade"></div>
        <img class="cover-nili-character" src="/recipe-posters/nili-character-crossed-arms-alpha-v1.png" alt="Nili">
        <div class="digital-cover-copy"><span>NILI'S KITCHEN</span><em>KİŞİYE ÖZEL TARİF KİTABI</em><h2>${escapeHtml(page.title)}</h2><p>${page.recipeCount} özel tarif</p><small>${escapeHtml(page.dedication)}</small></div>
        <div class="cover-brush-message">Taze • Geleneksel • Lezzetli ♡</div>
      </article>`
    : page.type === "intro"
      ? renderIntroSpread(page)
    : page.type === "contents"
      ? renderContentsSpread(page)
    : page.type === "colophon"
      ? renderColophonPage(page)
    : page.type === "backcover"
      ? renderBackCover(page)
      : page.recipe._ebookSummary ? `<div class="ebook-detail-status" role="status">Tarif yükleniyor…</div>` : renderRecipeSpread(page);
  if(page.type==="recipe"&&page.recipe._ebookSummary)loadBookPageDetails(page);
  $("previousPage").disabled=flipbookIndex===0;
  $("nextPage").disabled=flipbookIndex===flipbookPages.length-1;
  $("pageCounter").textContent=page.type==="cover" ? "Kapak" : page.type==="intro" ? "2–3" : page.type==="contents" ? `${page.copy.contents} ${page.part}` : page.type==="colophon" ? "Teşekkür ve telif" : page.type==="backcover" ? "Arka kapak" : `${flipbookIndex+1} / ${flipbookPages.length}`;
}

async function loadBookPageDetails(page){
 if(page._pending)return;
 page._pending=true;
 try{const data=await post("/ebook-selection/detail",{id:page.recipeId,lang:page.lang});page.recipe=data.recipe;if(flipbookPages[flipbookIndex]===page)renderFlipbook();}
 catch(e){if(flipbookPages[flipbookIndex]===page)$("flipbookPage").innerHTML=`<div class="ebook-detail-status">${escapeHtml(e.message)} <button type="button" id="retryBookDetail">Tekrar dene</button></div>`;const b=$("retryBookDetail");if(b)b.onclick=ev=>{ev.stopPropagation();renderFlipbook();};}
 finally{page._pending=false;}
}
function openBook(chosen,example=false){
 const cover={type:"cover",title:$("bookTitle").value.trim()||"Benim Tarif Kitabım",image:mediaUrl(recipeImage(chosen[0])),recipeCount:chosen.length,dedication:dedication()||(example?"Emine’ye sevgilerle":"")};
 flipbookPages=createBookPages(chosen,cover);flipbookIndex=0;renderFlipbook();$("draftModal").hidden=false;setDraftStatus("Kitap önizlemesi açıldı.","success");
}
async function orderConfig(){
 try{const r=await fetch(API_BASE+"/ebook-orders/config",{cache:"no-store"});if(!r.ok)return;const config=await r.json();checkoutEnabled=config.checkoutEnabled===true;
 }catch{}
}
orderConfig();
async function loadSampleBook(){
 const b=$("productPreviewButton");
 try{
  const r=await fetch("/ebook-sample/manifest.json",{cache:"no-store"});
  if(!r.ok)return;const m=await r.json();
  if(m.version!==2||m.language!=="en"||m.recipeCount!==50||m.pageCount!==62||!Array.isArray(m.pages)||m.pages.length!==m.pageCount||!m.pages.every((p,i)=>p==="page-"+String(i+1).padStart(3,"0")+".webp"))return;
  const pages=m.pages.map(p=>({type:"sample",image:"/ebook-sample/"+p}));
  b.disabled=false;b.textContent="50 tariflik İngilizce numuneyi incele";
  b.onclick=()=>{flipbookPages=pages;flipbookIndex=0;renderFlipbook();$("draftModal").hidden=false;$("closeDraft").focus();};
 }catch{}
}
loadSampleBook();
$("draftButton").addEventListener("click",async()=>{
 if(busy)return;busy=true;updateBookSummary();invalidateConfirmation();setDraftStatus("Tarif seçimi kontrol ediliyor…");
 try{
  const manual=mode()==="manual"&&size()!=="full",chosen=manual?[...selectedRecipes.values()]:await autoSelect();
  if(!chosen.length||(size()!=="full"&&chosen.length!==targetSize()))throw new Error("Tarif seçimini tamamla.");
  confirmedSelection={size:size(),lang:$("bookLanguage").value,title:$("bookTitle").value.trim(),recipient:$("recipientName").value.trim(),message:$("bookMessage").value.trim(),recipeIds:chosen.map(idOf)};
  $("orderSelectionCount").textContent=chosen.length+" tarif · "+$("bookLanguage").selectedOptions[0].textContent+" · "+confirmedSelection.title;
  $("orderRecipeList").replaceChildren(...chosen.map(r=>{const li=document.createElement("li");li.textContent=r.title||"";return li;}));
  $("orderConfirmation").hidden=false;$("orderForm").hidden=!checkoutEnabled;$("orderAvailability").textContent=checkoutEnabled?"Bilgilerini girip ödeme aşamasına geç.":"Seçimin hazır. Ödeme sistemi henüz açılmadı; sipariş alınmadı.";
  setDraftStatus("Tarif seçimin onaylandı.","success");
 }catch(e){setDraftStatus(e.message,"error");}finally{busy=false;updateBookSummary();}
});
$("orderForm").addEventListener("submit",async event=>{
 event.preventDefault();if(!checkoutEnabled||!confirmedSelection||busy)return;
 try{
  // Guard against stale selections and duplicate clicks.
  busy=true;$("orderSubmit").disabled=true;
  const data=await post("/ebook-orders",{...confirmedSelection,name:$("customerName").value,email:$("customerEmail").value,confirmed:$("confirmOrder").checked});
  if(!data.checkoutUrl)throw new Error("Ödeme bağlantısı oluşturulamadı.");
  const target=new URL(data.checkoutUrl);if(target.protocol!=="https:"||target.username||target.password)throw new Error("Geçersiz ödeme bağlantısı.");
  location.assign(target.href);
 }catch(e){$("orderAvailability").textContent=e.message;}
 finally{busy=false;$("orderSubmit").disabled=false;updateBookSummary();}
});
$("previousPage").addEventListener("click",()=>{if(flipbookIndex>0){flipbookIndex--;renderFlipbook("previous");}});
$("nextPage").addEventListener("click",()=>{if(flipbookIndex<flipbookPages.length-1){flipbookIndex++;renderFlipbook("next");}});
$("flipbookPage").addEventListener("click",event=>{
  if(event.target.closest("#retryBookDetail"))return;
  const jump=event.target.closest("[data-book-page]");
  if(jump){
    flipbookIndex=Number(jump.dataset.bookPage);
    renderFlipbook("next");
    return;
  }
  const rect=event.currentTarget.getBoundingClientRect();
  if(event.clientX < rect.left + rect.width/2) $("previousPage").click();
  else $("nextPage").click();
});
$("closeDraft").addEventListener("click", () => {$("draftModal").hidden=true;$("productPreviewButton").focus();});
document.addEventListener("keydown",event=>{if($("draftModal").hidden)return;if(event.key==="Escape")$("closeDraft").click();else if(event.key==="ArrowLeft")$("previousPage").click();else if(event.key==="ArrowRight")$("nextPage").click();});
$("draftModal").addEventListener("click", event => { if(event.target === $("draftModal")) $("draftModal").hidden = true; });

const initialLang=new URLSearchParams(location.search).get("lang")||(()=>{try{return localStorage.getItem("niliKitchenLangV2")}catch{return null}})();
if([...$("bookLanguage").options].some(o=>o.value===initialLang))$("bookLanguage").value=initialLang;
updateBookSummary();
loadOptions();
refreshCount();
