import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
import "./premium-card.js";
const card=globalThis.NiliPremiumCard;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const W=1313,H=2188;
const copy={
 en:["Premium Recipe Collection","Welcome to Nili’s Kitchen","Contents","Page","Recipes","From our kitchen to yours","About this collection","A world of flavours","Discover. Cook. Share.","Prepared especially for","These recipes come from the Nili’s Kitchen recipe archive. Nutrition and other information that has not been verified is left blank."],
 tr:["Premium Tarif Koleksiyonu","Nili’s Kitchen’a hoş geldiniz","İçindekiler","Sayfa","Tarif","Mutfağımızdan mutfağınıza","Bu koleksiyon hakkında","Lezzetlerle dolu bir dünya","Keşfet. Pişir. Paylaş.","Özel olarak hazırlanan kişi","Tarifler Nili’s Kitchen arşivinden seçildi. Doğrulanmamış besin değerleri ve bilgiler boş bırakılmıştır."]
};
// Other languages are explicitly not enabled until their book-level copy and typography are reviewed.
export const BOOK_PDF_LANGUAGES=Object.freeze(Object.keys(copy));
const chunks=(a,n)=>Array.from({length:Math.ceil(a.length/n)},(_,i)=>a.slice(i*n,(i+1)*n));
const titleOf=r=>String(r.originalTitle||r.title||"");
export function validateBookPdfInput(book,recipes){
 if(!copy[book.lang]||!book.title?.trim()||book.title.length>70||!Array.isArray(recipes)||recipes.length<1||recipes.length>10000)throw Error("Invalid book or unsupported PDF language");
 if((book.recipient||"").length>100||(book.message||"").length>300)throw Error("Dedication too long");
 const keys=new Set(),titles=new Set();
 for(const r of recipes){
  const key=titleOf(r).trim().normalize("NFKC").toLowerCase();
  if(!r.id||keys.has(r.id)||!key||titles.has(key)||r._localizedLang!==book.lang||r._detailsLocalized!==true||r._translationUnavailable||!card.ingredientRows(r).length||!card.steps(r).length||!r.photoPath)throw Error("Incomplete, duplicate or non-verified recipe: "+String(r.id));
  keys.add(r.id);titles.add(key);
 }
}
const css=`
@page{size:1313pt 2188pt;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#285b48;font-family:Arial,sans-serif}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}
.sheet{position:relative;width:1313pt;height:2188pt;overflow:hidden;break-after:page;break-inside:avoid;background:#fff}.sheet:last-child{break-after:auto}
.sheet h1,.sheet h2,.sheet h3{font-family:Caveat,Arial,sans-serif}.sheet img{display:block;object-fit:cover}
.book-header{position:absolute;top:5%;left:7%;right:7%;height:19%;text-align:center}.book-header img{width:12%;height:47%;object-fit:contain;margin:0 auto 2%}.book-header h1{font-size:76px;line-height:1.06;margin:1% 0;color:#285b48}.book-header p{font-size:34px;color:#e87428;margin:1% 0}
.cover-big{position:absolute;top:25.6%;height:50%;width:100%}.cover-small{position:absolute;top:76%;height:19.5%;width:100%;display:grid;grid-template-columns:1fr 1fr;gap:10px}.cover-small img{width:100%;height:100%;min-height:0}
.cover-site{position:absolute;bottom:1.3%;width:100%;text-align:center;font-size:28px}
.book-inner{padding:6.7% 7% 5%;font-size:35px;line-height:1.4}.book-inner h2{font-size:70px;line-height:1.05;margin:0 0 2.5%}.inner-logo{position:absolute;right:5%;top:2.1%;width:9%;height:6%;object-fit:contain!important}
.book-inner p{margin:0 0 3%;white-space:pre-wrap;overflow-wrap:anywhere}.inner-rule{border:0;border-top:2px solid #bd9140;margin:5% 0}
.book-footer{position:absolute;bottom:1.6%;left:7%;right:7%;border-top:2px solid #bd9140;padding-top:.8%;font-size:23px;display:flex;justify-content:space-between}
.toc-list{display:grid;grid-template-columns:1fr;gap:18px}.toc-row{height:310px;display:grid;grid-template-columns:25% 1fr;gap:5%;align-items:center;overflow:hidden}.toc-row img{width:100%;height:270px}.toc-row h3{font-size:51px;line-height:1.05;margin:0 0 1%;overflow-wrap:anywhere}.toc-row p{font-size:28px;color:#718078;margin:0}.toc-row span{font-size:25px;background:#eee5d4;padding:8px 20px;border-radius:12px;display:inline-block;margin-top:14px}
.dedication{height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:12%;gap:40px}.dedication img{width:250px;height:250px;object-fit:contain}.dedication h2{font:700 76px/1.1 Caveat,Arial,sans-serif;overflow-wrap:anywhere;margin:0;max-width:100%}.dedication p{font-size:48px;white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;margin:0}
.closing-photo{width:100%;height:36%;margin:7% 0;object-fit:cover}.back-photo{position:absolute;top:29%;height:37%;width:100%}.back-block{position:absolute;top:66%;height:34%;width:100%;background:#eee5d4;text-align:center;padding-top:13%;font-size:35px}.back-block h2{font-size:70px}
.recipe-sheet .premium-card{width:100%;height:100%;min-height:0;font-family:Arial,sans-serif}.recipe-sheet .pc-photo{min-height:0;height:100%}.recipe-sheet .pc-content{min-height:0}.recipe-sheet .pc-column{min-height:0}.recipe-sheet .pc-sources ul{display:none}.recipe-sheet .pc-sources[open] ul{display:flex;flex-wrap:wrap;gap:.7cqw;margin:0}.recipe-sheet .pc-sources summary:after{display:none}
.recipe-sheet .pc-logo{display:none}.recipe-sheet .pc-footer img{object-fit:contain}
.recipe-sheet .recipe-top-logo{position:absolute;top:2.1%;right:3.1%;width:9%;height:6%;object-fit:contain;z-index:3}
.recipe-sheet .pc-country .pdf-flag{width:2.7cqw;height:1.8cqw;object-fit:contain;flex-shrink:0}
.recipe-sheet .pc-spine-flag .pdf-flag{width:4.2cqw;height:2.8cqw;object-fit:contain}
`;
function footer(n){return '<footer class="book-footer"><span>Nili’s Kitchen · niliskitchen.com</span><span>'+n+'</span></footer>';}
function picture(name,cls=""){return '<img class="'+cls+'" src="'+esc(name)+'" alt="">';}
export function buildBookSheets(book,recipes,assets){
 const L=copy[book.lang],logo=assets.logo,photo=i=>assets.photos[i],pages=[],ded=Boolean(book.recipient?.trim()||book.message?.trim()),entries=chunks(recipes,6),recipeStart=2+(ded?1:0)+entries.length;
 const wrap=(body,cls="")=>'<section class="sheet '+cls+'">'+body+'</section>';
 pages.push(wrap('<header class="book-header">'+picture(logo)+'<h1>'+esc(book.title)+'</h1><p>'+esc(L[0])+' · '+recipes.length+' '+esc(L[4])+'</p></header>'+picture(photo(0),"cover-big")+'<div class="cover-small">'+picture(photo(Math.min(1,recipes.length-1)))+picture(photo(Math.min(2,recipes.length-1)))+'</div><div class="cover-site">niliskitchen.com</div>'));
 if(ded)pages.push(wrap('<div class="dedication">'+picture(logo)+(book.recipient?'<p>'+esc(L[9])+'</p><h2>'+esc(book.recipient)+'</h2>':'')+(book.message?'<p>'+esc(book.message)+'</p>':'')+'</div>'+footer(pages.length+1)));
 entries.forEach((group,j)=>{
  const intro=j===0?'<h2>'+esc(L[1])+'</h2><p>'+esc(L[10])+'</p><hr class="inner-rule">':'';
  const rows=group.map((r,k)=>{const i=j*6+k;return '<div class="toc-row">'+picture(photo(i))+'<div><h3>'+esc(titleOf(r))+'</h3><p>'+esc([r.country,r.category].filter(Boolean).join(" · "))+'</p><span>'+esc(L[3])+' '+(recipeStart+i)+'</span></div></div>';}).join("");
  pages.push(wrap(picture(logo,"inner-logo")+intro+'<h2>'+esc(L[2])+'</h2><div class="toc-list">'+rows+'</div>'+footer(pages.length+1),"book-inner"));
 });
 recipes.forEach((r,i)=>{
  let html=card.render({...r,image:"https://local.invalid/dish",mediaUrl:"",originalMediaUrl:"",imageUrl:"",photo:"",mediaUrls:[]},{lang:book.lang,pageNumber:recipeStart+i}).replaceAll('src="https://local.invalid/dish"','src="'+esc(photo(i))+'"').replaceAll('src="/logo-transparent.png"','src="'+esc(logo)+'"');
  const flag=assets.flags?.[i];
  if(flag){
   const flagImage=picture(flag,"pdf-flag");
   html=html.replace(/(<div class="pc-country">)<span>[^<]*<\/span>/,(_m,a)=>a+flagImage)
    .replace(/(<span class="pc-spine-flag">)[^<]*(<\/span>)/,(_m,a,b)=>a+flagImage+b);
  }else{
   // No font-dependent emoji in a PDF. Ambiguous origin has no flag.
   html=html.replace(/(<div class="pc-country">)<span>[^<]*<\/span>/,"$1").replace(/(<span class="pc-spine-flag">)[^<]*(<\/span>)/,"$1$2");
  }
  html=html.replace('<div class="pc-content"',picture(logo,"recipe-top-logo")+'<div class="pc-content"');
  // PDF has no expanding HTML controls. Keep all verified source URLs as compact clickable links.
  let n=0;
  html=html.replace('<details class="pc-sources">','<details class="pc-sources" open>').replace(/(<a href="[^"]+"[^>]*>)[^<]*(<\/a>)/g,(_m,b,e)=>b+(++n)+e);
  pages.push(wrap(html,"recipe-sheet"));
 });
 pages.push(wrap('<h2>'+esc(L[5])+'</h2>'+picture(photo(recipes.length-1),"closing-photo")+'<h2>'+esc(L[6])+'</h2><p>'+esc(L[10])+'</p>'+footer(pages.length+1),"book-inner"));
 pages.push(wrap('<header class="book-header">'+picture(logo)+'<h1>'+esc(L[7])+'</h1><p>Nili’s Kitchen</p></header>'+picture(photo(Math.min(1,recipes.length-1)),"back-photo")+'<div class="back-block"><h2>'+esc(L[8])+'</h2><p>niliskitchen.com</p></div>'));
 return pages;
}
function command(bin,args,timeout=240000){
 const r=spawnSync(bin,args,{encoding:"utf8",timeout,maxBuffer:24*1024*1024,stdio:["ignore","pipe","pipe"]});
 if(r.error||r.status!==0)throw Error("PDF tool failed: "+bin+" "+String(r.error?.message||r.stderr||r.status).slice(-400));return r.stdout;
}
function pageCount(file){const m=command("pdfinfo",[file]).match(/^Pages:\s+(\d+)/m);if(!m)throw Error("PDF page count unavailable");return Number(m[1]);}
const checkScript=`<script>window.addEventListener('load',()=>document.fonts.ready.then(()=>{let errors=[];document.querySelectorAll('.sheet').forEach((s,i)=>{const r=s.getBoundingClientRect(),foot=s.querySelector('.book-footer'),card=s.querySelector('.premium-card'),c=s.querySelector('.pc-content');if(c){let footer=c.querySelector('.pc-footer'),columns=c.querySelector('.pc-columns');if(columns.getBoundingClientRect().bottom>footer.getBoundingClientRect().top+1||footer.getBoundingClientRect().bottom>r.bottom+1||card.scrollHeight>card.clientHeight+2)errors.push(i+1)}else{let list=s.querySelector('.toc-list');if(list&&list.getBoundingClientRect().bottom>(foot?.getBoundingClientRect().top||r.bottom)-10)errors.push(i+1);let d=s.querySelector('.dedication');if(d&&d.scrollHeight>d.clientHeight+2)errors.push(i+1)}if([...s.querySelectorAll('img')].some(im=>!im.complete||!im.naturalWidth))errors.push(i+1)});document.body.setAttribute('data-layout',errors.length?'FAIL:'+errors.join(','):'OK')}));</script>`;
function html(sheets,styles,font){
 return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file: data:; font-src file: data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\';"><style>'+styles.replace(/@font-face\{[^}]+\}/g,"")+'@font-face{font-family:Caveat;src:url("'+font+'") format("truetype");font-weight:400 700}'+css+'</style></head><body>'+sheets.join("")+checkScript+'</body></html>';
}
export function generateEbookPdf({book,recipes,output,assetRoot,chromium=process.env.NILI_CHROMIUM||"/usr/bin/chromium",allowNoSandbox=false}){
 validateBookPdfInput(book,recipes);
 const target=path.resolve(output);if(fs.existsSync(target))throw Error("Output already exists");
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"nili-ebook-"));
 try{
  const asset=(file,name)=>{const p=path.join(temp,name);fs.copyFileSync(file,p);return pathToFileURL(p).href;};
  const logo=asset(path.join(assetRoot,"logo-transparent.png"),"logo.png"),font=asset(path.join(assetRoot,"assets/fonts/Caveat-Variable.ttf"),"caveat.ttf");
  const photos=recipes.map((r,i)=>{const ext=path.extname(r.photoPath).toLowerCase();if(![".jpg",".jpeg",".png",".webp"].includes(ext))throw Error("Unsupported local photo "+r.id);return asset(r.photoPath,"photo-"+i+ext);});
  const flags=recipes.map((r,i)=>r.flagPath?asset(r.flagPath,"flag-"+i+".svg"):"");
  const styles=fs.readFileSync(path.join(assetRoot,"premium-card.css"),"utf8"),sheets=buildBookSheets(book,recipes,{logo,photos,flags});
  const parts=[];for(const [i,batch] of chunks(sheets,20).entries()){
   const input=path.join(temp,"batch-"+i+".html"),pdf=path.join(temp,"batch-"+i+".pdf"),profile=path.join(temp,"profile-"+i);
   fs.writeFileSync(input,html(batch,styles,font),{mode:0o600});
   const args=["--headless","--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--disable-component-update","--no-first-run","--no-default-browser-check","--allow-file-access-from-files","--virtual-time-budget=3000","--user-data-dir="+profile,...(allowNoSandbox?["--no-sandbox"]:[])];
   const dom=command(chromium,[...args,"--dump-dom",pathToFileURL(input).href]);
   if(!/data-layout="OK"/.test(dom))throw Error("Layout or image check failed in batch "+(i+1)+": "+(dom.match(/data-layout="([^"]+)"/)?.[1]||"unavailable"));
   command(chromium,[...args,"--no-pdf-header-footer","--print-to-pdf="+pdf,pathToFileURL(input).href]);
   if(pageCount(pdf)!==batch.length)throw Error("Unexpected PDF pagination "+(i+1));parts.push(pdf);
  }
  const combined=path.join(temp,"complete.pdf");if(parts.length===1)fs.copyFileSync(parts[0],combined);else command("pdfunite",[...parts,combined]);
  if(pageCount(combined)!==sheets.length)throw Error("Combined PDF page count mismatch");
  const staging=target+"."+process.pid+".tmp";try{fs.copyFileSync(combined,staging,fs.constants.COPYFILE_EXCL);fs.chmodSync(staging,0o600);fs.linkSync(staging,target);}finally{fs.rmSync(staging,{force:true});}
  return {file:target,recipes:recipes.length,pages:sheets.length,language:book.lang};
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
