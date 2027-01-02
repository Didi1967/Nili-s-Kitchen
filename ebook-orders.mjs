import fs from "node:fs";
import path from "node:path";
import {randomUUID,createHash,randomBytes,timingSafeEqual} from "node:crypto";
import {BOOK_LANGUAGES,BOOK_SIZES,distinct} from "./ebook-selection.mjs";

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const MAX_RECIPES=10000, clean=(v,max)=>typeof v==="string"?v.trim().slice(0,max):"";
const uid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const hash=s=>createHash("sha256").update(s).digest("hex");
const validMoney=x=>x&&Number.isSafeInteger(x.amountMinor)&&x.amountMinor>0&&["TRY","USD","EUR"].includes(x.currency);
const safeEqual=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function validateEbookOrder(body,pool){
 const b=body||{},lang=clean(b.lang,8),size=String(b.size||"");
 if(!BOOK_LANGUAGES.includes(lang)||(size!=="full"&&!BOOK_SIZES.includes(Number(size))))throw fail("Geçersiz kitap paketi veya dili.");
 const name=clean(b.name,100),email=clean(b.email,254).toLowerCase(),title=clean(b.title,70),recipient=clean(b.recipient,100),message=clean(b.message,300);
 if(!name||!title||!/^([^\s@<>]+)@([^\s@<>]+\.[^\s@<>]+)$/.test(email)||/[\r\n]/.test(email)||b.confirmed!==true)throw fail("Ad, e-posta, kitap adı ve sipariş onayı zorunlu.");
 const all=distinct(pool),byId=new Map(all.map(r=>[String(r.id),r]));
 if(!Array.isArray(b.recipeIds)||!b.recipeIds.length||b.recipeIds.length>MAX_RECIPES||b.recipeIds.some(id=>typeof id!=="string"||id.length>180))throw fail("Tarif seçimi geçersiz.");
 const ids=b.recipeIds;
 if(new Set(ids).size!==ids.length||ids.some(id=>!byId.has(id)))throw fail("Tekrarlı veya arşivde olmayan tarif var.");
 if(ids.length!==(size==="full"?all.length:Number(size)))throw fail("Seçilen tarif sayısı paketle eşleşmiyor.");
 return {lang,size,name,email,title,recipient,message,recipes:ids.map(id=>({id,title:String(byId.get(id).title||"")}))};
}
export function createEbookOrderStore({directory,now=()=>new Date().toISOString()}){
 const root=path.resolve(directory);
 const file=id=>{if(!uid.test(String(id)))throw fail("Sipariş bulunamadı.",404);return path.join(root,id+".json");};
 const read=id=>{try{return JSON.parse(fs.readFileSync(file(id),"utf8"));}catch(e){if(e.code==="ENOENT")throw fail("Sipariş bulunamadı.",404);throw e;}};
 const write=o=>{fs.mkdirSync(root,{recursive:true,mode:0o700});const target=file(o.id),tmp=target+"."+randomUUID()+".tmp";try{fs.writeFileSync(tmp,JSON.stringify(o),{mode:0o600,flag:"wx"});fs.renameSync(tmp,target);}finally{fs.rmSync(tmp,{force:true});}return o;};
 const list=()=>{if(!fs.existsSync(root))return[];return fs.readdirSync(root).filter(n=>n.endsWith(".json")&&uid.test(n.slice(0,-5))).map(n=>read(n.slice(0,-5))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));};
 const update=(o,fields)=>write({...o,...fields,updatedAt:now()});
 const create=(selection,quote)=>{
  if(!validMoney(quote))throw fail("Ödeme tutarı henüz tanımlanmadı.",503);
  return write({...selection,id:randomUUID(),createdAt:now(),updatedAt:now(),status:"awaiting_payment",quote:{amountMinor:quote.amountMinor,currency:quote.currency},payment:null});
 };
 // Only a server-side payment adapter can call this method after signature and provider lookup.
 // No public or Admin route accepts these fields as payment confirmation.
 const recordVerifiedPayment=(id,verified)=>{
  const o=read(id);
  if(!validMoney(verified)||verified.status!=="paid"||!clean(verified.provider,50)||!clean(verified.transactionId,180)||verified.orderId!==o.id||verified.amountMinor!==o.quote.amountMinor||verified.currency!==o.quote.currency)throw fail("Ödeme doğrulanamadı.",409);
  if(o.payment){if(o.payment.provider===verified.provider&&o.payment.transactionId===verified.transactionId)return o;throw fail("Siparişin farklı ödemesi var.",409);}
  if(o.status!=="awaiting_payment"||list().some(x=>x.payment?.provider===verified.provider&&x.payment?.transactionId===verified.transactionId))throw fail("Ödeme tekrar kullanılamaz.",409);
  return update(o,{status:"paid",payment:{provider:verified.provider,transactionId:verified.transactionId,amountMinor:verified.amountMinor,currency:verified.currency,verifiedAt:now()}});
 };
 const beginProduction=id=>{
  const o=read(id);if(!o.payment||!["paid","production_failed"].includes(o.status))throw fail("Yalnızca doğrulanmış ödemeli sipariş üretilebilir.",409);
  if(list().some(x=>x.status==="producing"||x.status==="sending"))throw fail("Başka bir kitap üretimde. Tamamlanmasını bekleyin.",409);
  return update(o,{status:"producing",approvedAt:now(),error:null});
 };
 const productionFailed=(id,error)=>{const o=read(id);if(o.status!=="producing")throw fail("Geçersiz üretim durumu.",409);return update(o,{status:"production_failed",error:clean(error,300)||"Kitap hazırlanamadı."});};
 const beginDelivery=id=>{
  const o=read(id);if(o.status!=="producing")throw fail("Üretim onayı yok.",409);
  const token=randomBytes(32).toString("base64url");
  update(o,{status:"sending",deliveryTokenHash:hash(token),deliveryExpiresAt:new Date(Date.parse(now())+7*86400000).toISOString()});
  return token;
 };
 const finishDelivery=(id,ok)=>{
  const o=read(id);if(o.status!=="sending")throw fail("Geçersiz teslim durumu.",409);
  // Uncertain SMTP result must not automatically send again.
  return update(o,{status:ok?"delivered":"delivery_review",deliveredAt:ok?now():null,error:ok?null:"E-posta teslimi doğrulanamadı; kontrol gerekiyor."});
 };
 const authorizeDownload=(id,token)=>{const o=read(id);return ["sending","delivered","delivery_review"].includes(o.status)&&typeof token==="string"&&token.length===43&&safeEqual(o.deliveryTokenHash,hash(token))&&Date.parse(o.deliveryExpiresAt)>Date.parse(now());};
 const adminView=o=>{const {deliveryTokenHash,...rest}=o;return rest;};
 return {create,read,list,recordVerifiedPayment,beginProduction,productionFailed,beginDelivery,finishDelivery,authorizeDownload,adminView};
}

export function registerEbookOrderRoutes(app,{store,getPool,requireAdmin,checkout=null,produce=null,sendDelivery=null,downloadFile=null,sampleStatus=null}){
 const available=()=>Boolean(checkout&&produce&&sendDelivery&&downloadFile);
 const problem=(res,e)=>res.status(e.status||500).json({error:e.status?e.message:"İşlem tamamlanamadı."});
 app.get("/ebook-orders/config",(_req,res)=>res.json({checkoutEnabled:available(),sampleAvailable:false}));
 app.post("/ebook-orders",async(req,res)=>{
  if(!available())return res.status(503).json({error:"Sipariş ve ödeme sistemi henüz açılmadı."});
  try{const selection=validateEbookOrder(req.body,await getPool());const quote=await checkout.quote(selection);const order=store.create(selection,quote);const session=await checkout.start(order);return res.status(201).json({id:order.id,checkoutUrl:session.url});}
  catch(e){return problem(res,e);}
 });
 app.get("/admin/ebook-orders",requireAdmin,(_req,res)=>{
  res.set("Cache-Control","no-store");
  try{return res.json({productionEnabled:available(),orders:store.list().filter(o=>o.payment).map(store.adminView)});}catch(e){return problem(res,e);}
 });
 app.get("/admin/ebook-orders/sample-readiness",requireAdmin,async(_req,res)=>{
  res.set("Cache-Control","no-store");
  try{return res.json(sampleStatus?await sampleStatus():{available:0,required:50,ready:false});}catch(e){return problem(res,e);}
 });
 app.post("/admin/ebook-orders/:id/approve",requireAdmin,async(req,res)=>{
  if(!available())return res.status(503).json({error:"Ödeme ve PDF teslim altyapısı henüz açılmadı."});
  let order;
  try{order=store.beginProduction(req.params.id);}catch(e){return problem(res,e);}
  res.status(202).json({id:order.id,status:"producing"});
  try{await produce(order);}catch{store.productionFailed(order.id,"PDF üretimi başarısız. Kitap ve posta gönderilmedi.");return;}
  const token=store.beginDelivery(order.id);
  try{store.finishDelivery(order.id,Boolean(await sendDelivery(order,token)));}catch{store.finishDelivery(order.id,false);}
 });
 app.get("/ebook-orders/:id/download",async(req,res)=>{
  try{if(!downloadFile||!store.authorizeDownload(req.params.id,req.query.token))throw fail("İndirme bağlantısı geçersiz.",404);res.set("Cache-Control","private, no-store");return res.download(await downloadFile(req.params.id),"Nilis-Kitchen.pdf");}catch(e){return problem(res,e);}
 });
}
