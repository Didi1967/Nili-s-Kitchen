/* Shared, read-only renderer for the approved premium recipe-card layout. */
(function(root){
"use strict";
const labels={
tr:["Malzemeler","Hazırlanışı","Porsiyon ve süre","Porsiyon","Hazırlık","Pişirme","Zorluk","Besin değerleri","Porsiyon başına","Enerji","Protein","Karbonhidrat","Yağ","Lif","Servis önerisi","Şefin püf noktası","Alerjen kontrolü","Ekipman","Saklama","Kaynaklar","Doğrulanmış veri yok","Dinlenme","Sıcaklık","Toplam"],
en:["Ingredients","Preparation","Servings and time","Servings","Prep","Cook","Difficulty","Nutrition","Per serving","Energy","Protein","Carbohydrate","Fat","Fibre","Serving suggestion","Chef’s tip","Allergen check","Equipment","Storage","Sources","Verified data unavailable","Resting","Temperature","Total"],
de:["Zutaten","Zubereitung","Portionen und Zeit","Portionen","Vorbereitung","Garzeit","Schwierigkeit","Nährwerte","Pro Portion","Energie","Protein","Kohlenhydrate","Fett","Ballaststoffe","Serviervorschlag","Küchentipp","Allergene","Ausrüstung","Aufbewahrung","Quellen","Keine verifizierten Daten","Ruhezeit","Temperatur","Gesamt"],
fr:["Ingrédients","Préparation","Portions et durée","Portions","Préparation","Cuisson","Difficulté","Nutrition","Par portion","Énergie","Protéines","Glucides","Lipides","Fibres","Suggestion de service","Conseil du chef","Allergènes","Matériel","Conservation","Sources","Données vérifiées indisponibles","Repos","Température","Total"],
es:["Ingredientes","Preparación","Porciones y tiempo","Porciones","Preparación","Cocción","Dificultad","Nutrición","Por porción","Energía","Proteínas","Carbohidratos","Grasas","Fibra","Sugerencia de servicio","Consejo del chef","Alérgenos","Equipo","Conservación","Fuentes","Sin datos verificados","Reposo","Temperatura","Total"],
pt:["Ingredientes","Preparação","Porções e tempo","Porções","Preparação","Cozimento","Dificuldade","Nutrição","Por porção","Energia","Proteínas","Carboidratos","Gordura","Fibra","Sugestão de serviço","Dica do chef","Alergénios","Equipamento","Conservação","Fontes","Dados verificados indisponíveis","Repouso","Temperatura","Total"],
ru:["Ингредиенты","Приготовление","Порции и время","Порции","Подготовка","Готовка","Сложность","Пищевая ценность","На порцию","Энергия","Белки","Углеводы","Жиры","Клетчатка","Рекомендация по подаче","Совет шефа","Аллергены","Инвентарь","Хранение","Источники","Нет проверенных данных","Отдых","Температура","Всего"],
ar:["المكونات","طريقة التحضير","الحصص والوقت","الحصص","التحضير","الطهي","الصعوبة","القيمة الغذائية","لكل حصة","الطاقة","البروتين","الكربوهيدرات","الدهون","الألياف","اقتراح التقديم","نصيحة الشيف","مسببات الحساسية","المعدات","الحفظ","المصادر","لا توجد بيانات موثقة","الراحة","درجة الحرارة","الإجمالي"],
ja:["材料","作り方","人数と時間","人数","準備","調理","難易度","栄養成分","1人分","エネルギー","タンパク質","炭水化物","脂質","食物繊維","盛り付け","シェフのコツ","アレルゲン","調理器具","保存","出典","確認済みデータなし","休ませる時間","温度","合計"],
zh:["材料","制作方法","份量与时间","份量","准备","烹饪","难度","营养成分","每份","能量","蛋白质","碳水化合物","脂肪","膳食纤维","食用建议","厨师技巧","过敏原","厨具","保存","来源","暂无已核实数据","静置","温度","总计"]
};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const str=v=>typeof v==="string"||typeof v==="number"?String(v).trim():"";
const first=(...v)=>v.map(str).find(Boolean)||"";
const normalize=v=>str(v).normalize("NFKD").replace(/\p{M}/gu,"").toLocaleLowerCase().replace(/ı/g,"i");
const countryCodes={turkey:"TR",turkiye:"TR",italy:"IT",italya:"IT",france:"FR",fransa:"FR",japan:"JP",japonya:"JP",mexico:"MX",meksika:"MX",india:"IN",hindistan:"IN",china:"CN",cin:"CN",greece:"GR",yunanistan:"GR",usa:"US",abd:"US",thailand:"TH",tayland:"TH"};
function flag(recipe,lang){
 const raw=first(recipe.countryCode,recipe.premiumMeta?.countryCode).toUpperCase();
 let code=/^[A-Z]{2}$/.test(raw)?raw:countryCodes[normalize(recipe.cuisineKey)]||countryCodes[normalize(recipe.country)];
 // Only an exact localized country name, never a guessed regional flag.
 if(!code&&typeof Intl.DisplayNames==="function"){
  try{const n=normalize(recipe.country);if(n){const display=new Intl.DisplayNames([lang],{type:"region",fallback:"none"});outer:for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){const k=String.fromCharCode(a,b);if(normalize(display.of(k))===n){code=k;break outer;}}}}catch{}
 }
 return code?[...code].map(c=>String.fromCodePoint(127397+c.charCodeAt(0))).join(""):"";
}
function safeLink(value){
 const text=str(value);
 try{const u=new URL(text);return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?u.href:"";}catch{return "";}
}
function safeImage(value,base){
 const text=str(value);
 if(!text)return "";
 try{const u=new URL(text,base);return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?u.href:"";}catch{return "";}
}
function ingredientRows(r){
 const source=r.extendedIngredients?.length?r.extendedIngredients:r.usedIngredients?.length?r.usedIngredients:r.ingredientsText||r.ingredients||[];
 const arr=Array.isArray(source)?source:String(source).split(/\r?\n|\s*[;•]\s*/);
 return arr.map(item=>{
  const raw=typeof item==="object"&&item?first(item.original,item.name):str(item);
  const name=typeof item==="object"&&item?str(item.name):"";
  const quantity=typeof item==="object"&&item?[str(item.quantity??item.amount),str(item.measure??item.unit)].filter(Boolean).join(" "):"";
  // Preserve source text if its separate name/amount cannot be verified.
  if(name&&quantity&&(!raw||raw===name||raw.includes(quantity)))return {name,quantity,group:str(item.group)};
  const split=raw.match(/^(.+?)\s+[–—-]\s+(.+)$/);
  return split&&/^(?:\d|[¼½¾⅓⅔⅛]|[-—])/.test(split[2])?{name:split[1],quantity:split[2]}:{name:raw,quantity:""};
 }).filter(x=>x.name);
}
function steps(r){
 const analyzed=(Array.isArray(r.analyzedInstructions)?r.analyzedInstructions:[]).flatMap(g=>Array.isArray(g?.steps)?g.steps:[]).map(x=>first(x?.step,x)).filter(Boolean);
 if(analyzed.length)return analyzed;
 if(Array.isArray(r.steps)&&r.steps.length)return r.steps.map(x=>first(x?.step,x)).filter(Boolean);
 return str(r.instructions).split(/(?:^|\s)\d{1,3}[.)]\s+|\r?\n+/).map(str).filter(Boolean);
}
function render(r,{lang="en",base="https://api.niliskitchen.com/",pageNumber=""}={}){
 r=r||{};if(!Object.hasOwn(labels,lang))lang="en";
 const L=labels[lang],m=r.premiumMeta||{},missing=L[20];
 const title=first(r.originalTitle,r.title),sub=first(m.subtitle,r.title!==title?r.title:""),country=first(r.country,r.cuisine);
 const subtitle=[r.category,sub].map(str).filter(Boolean).join(" · "),photo=safeImage(first(r.image,r.mediaUrl,r.originalMediaUrl,r.imageUrl,r.photo,r.mediaUrls?.[0]),base);
 const bar=(heading,content)=>`<section class="pc-section"><h3>${esc(heading)}</h3>${content}</section>`;
 const note=(heading,value)=>bar(heading,`<p>${value?esc(value):`<span class="pc-missing">${esc(missing)}</span>`}</p>`);
 const metric=(label,value)=>`<div class="pc-metric"><strong>${esc(value||"—")}</strong><small>${esc(label)}</small></div>`;
 const ingredients=ingredientRows(r),method=steps(r);
 const minutes=value=>{const v=str(value);return /^\d+(?:[.,]\d+)?$/.test(v)?v+" "+(lang==="tr"?"dk":lang==="ru"?"мин":lang==="ar"?"د":lang==="ja"||lang==="zh"?"分":"min"):v;};
 const time=[first(m.totalTime,r.totalTime)&&L[23]+": "+minutes(first(m.totalTime,r.totalTime)),m.passiveTime&&L[21]+": "+minutes(m.passiveTime),m.temperature&&L[22]+": "+m.temperature].filter(Boolean).join(" · ");
 // Only the explicit per-serving values provided by the authoritative data source.
 const n=m.nutritionPerServing||{},nutrition=[["energyKcal",L[9],"kcal"],["proteinG",L[10],"g"],["carbsG",L[11],"g"],["fatG",L[12],"g"],["fiberG",L[13],"g"]];
 const validNutrition=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0||typeof v==="string"&&/^\d+(?:[.,]\d+)?$/.test(v.trim());
 const hasNutrition=nutrition.some(([k])=>validNutrition(n[k]));
 const sources=[...new Set((Array.isArray(m.sources)?m.sources:[]).map(x=>safeLink(x?.url||x)).filter(Boolean))];
 const countryFlag=flag(r,lang);
 const sourceContent=sources.length?`<ul>${sources.map(url=>`<li><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a></li>`).join("")}</ul>`:`<p class="pc-missing">${esc(missing)}</p>`;
 const rows=ingredients.map(x=>`<li>${x.group?`<b class="pc-group">${esc(x.group)}</b>`:""}<span>${esc(x.name)}</span><span class="pc-qty">${esc(x.quantity)}</span></li>`).join("");
 return `<article class="premium-card" lang="${esc(lang)}" dir="ltr">
 <div class="pc-spine"><div class="pc-spine-title" dir="auto"><span>${esc(title)}</span>${sub&&sub!==title?`<em>${esc(sub)}</em>`:""}</div><span class="pc-spine-flag">${esc(countryFlag)}</span></div>
 <div class="pc-photo">${photo?`<img class="pc-food" src="${esc(photo)}" alt="${esc(title)}">`:""}<img class="pc-logo" src="/logo-transparent.png" alt="Nili’s Kitchen"></div>
 <div class="pc-content" dir="${lang==="ar"?"rtl":"ltr"}">
 <header class="pc-heading"><div class="pc-country"><span>${esc(countryFlag)}</span> ${esc(country)}</div><h2>${esc(title)}</h2><div class="pc-subtitle">${esc(subtitle)}</div>${m.description?`<p>${esc(m.description)}</p>`:""}</header>
 <div class="pc-columns">
 <div class="pc-column pc-method-column">
 ${bar(L[0],ingredients.length?`<ul class="pc-ingredients">${rows}</ul>`:`<p class="pc-missing">${esc(missing)}</p>`)}
 ${bar(L[1],method.length?`<ol class="pc-method">${method.map(s=>`<li>${esc(s)}</li>`).join("")}</ol>`:`<p class="pc-missing">${esc(missing)}</p>`)}
 </div>
 <div class="pc-column pc-details-column">
 ${bar(L[2],`<div class="pc-facts">${metric(L[3],first(r.servings,r.servingText))}${metric(L[4],minutes(first(r.prepTimeText,r.prepTime)))}${metric(L[5],minutes(first(r.cookTimeText,r.cookTime)))}${metric(L[6],m.difficulty)}</div>${time?`<p class="pc-time">${esc(time)}</p>`:""}`)}
 ${bar(L[7],`<p class="pc-nutrition-note">${esc(L[8])}${hasNutrition?"":" · "+esc(missing)}</p><div class="pc-nutrition">${nutrition.map(([key,label,unit])=>metric(label+" · "+unit,validNutrition(n[key])?String(n[key]):"")).join("")}</div>`)}
 ${note(L[14],m.servingSuggestion)}${note(L[15],m.tip)}${note(L[16],m.allergens)}${note(L[17],m.equipment)}${note(L[18],m.storage)}
 <details class="pc-sources"><summary>${esc(L[19])}</summary>${sourceContent}</details>
 </div></div>
 <footer class="pc-footer"><img src="/logo-transparent.png" alt=""><span>Copyright © ${new Date().getFullYear()} Nili’s Kitchen</span><span>${esc(pageNumber)} · niliskitchen.com</span></footer>
 </div></article>`;
}
root.NiliPremiumCard=Object.freeze({render,ingredientRows,steps,safeLink,labels});
})(typeof globalThis!=="undefined"?globalThis:this);
