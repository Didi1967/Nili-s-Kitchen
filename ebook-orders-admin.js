"use strict";
(()=>{
const $=id=>document.getElementById(id),api=["localhost","127.0.0.1"].includes(location.hostname)?"http://127.0.0.1:3000":"https://api.niliskitchen.com";
const token=()=>sessionStorage.getItem("niliAdminSession")||"";
function deny(){ $("workspace").hidden=true;$("sessionStatus").hidden=false;$("sessionStatus").textContent="Admin oturumu gerekli. Admin panelinden giriş yapın.";}
async function request(route,options={}){
 if(!token()){deny();throw Error("Admin oturumu gerekli.");}
 const r=await fetch(api+route,{...options,cache:"no-store",headers:{Authorization:"Bearer "+token(),...(options.headers||{})}});
 if(r.status===401){deny();throw Error("Admin oturumu sona erdi.");}
 const data=await r.json();if(!r.ok)throw Error(data.error||"İşlem başarısız.");return data;
}
const stateLabels={paid:"Onay bekliyor",producing:"Üretiliyor",sending:"E-posta gönderiliyor",delivered:"Teslim edildi",production_failed:"Üretim başarısız",delivery_review:"E-posta kontrolü gerekiyor"};
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function row(dl,k,v){dl.append(el("dt",k),el("dd",String(v??"—")));}
let waiting=false;
function render(data){
 $("productionStatus").textContent=data.productionEnabled?"Ödemesi doğrulanmış siparişi kontrol edip üretime onay ver.":"Ödeme ve PDF/e-posta entegrasyonu henüz devreye alınmadı.";
 const holder=$("orders");holder.replaceChildren();
 if(!data.orders.length){holder.append(el("p","Doğrulanmış ödemeli sipariş yok."));return;}
 for(const order of data.orders){
  const card=el("article");card.className="order";card.append(el("h2",order.title),el("p",stateLabels[order.status]||order.status));
  const dl=el("dl"),money=new Intl.NumberFormat("tr-TR",{style:"currency",currency:order.payment.currency}).format(order.payment.amountMinor/100);
  for(const [k,v] of [["Sipariş",order.id],["Müşteri",order.name],["E-posta",order.email],["Dil",order.lang],["Tarif sayısı",order.recipes.length],["İthaf",order.recipient],["Mesaj",order.message],["Ödeme",money],["Sağlayıcı",order.payment.provider],["İşlem",order.payment.transactionId],["Ödeme doğrulandı",order.payment.verifiedAt]])row(dl,k,v);
  card.append(dl);const details=el("details"),list=el("ol");details.append(el("summary","Seçilen tarifler ("+order.recipes.length+")"));for(const r of order.recipes)list.append(el("li",r.title+" · "+r.id));details.append(list);card.append(details);
  if(order.error)card.append(el("p",order.error));
  if(["paid","production_failed"].includes(order.status)){
   const b=el("button","Kitabı Üret ve Gönder");b.type="button";b.disabled=!data.productionEnabled;b.onclick=async()=>{
    if(waiting)return;
    if(!window.confirm(order.name+" — "+order.recipes.length+" tarif, "+order.lang+" dilinde PDF üretilecek ve "+order.email+" adresine teslim bağlantısı gönderilecek. Onaylıyor musun?"))return;
    waiting=true;b.disabled=true;try{await request("/admin/ebook-orders/"+encodeURIComponent(order.id)+"/approve",{method:"POST"});await load();}catch(e){$("productionStatus").textContent=e.message;}finally{waiting=false;b.disabled=false;}
   };card.append(b);
  }holder.append(card);
 }
}
async function load(){try{const data=await request("/admin/ebook-orders");$("workspace").hidden=false;$("sessionStatus").hidden=true;render(data);}catch(e){if(token()){$("workspace").hidden=true;$("sessionStatus").hidden=false;$("sessionStatus").textContent=e.message;}}}
$("reload").onclick=load;
$("sampleCheck").onclick=async()=>{const b=$("sampleCheck");b.disabled=true;$("sampleStatus").textContent="Onaylı İngilizce kartlar kontrol ediliyor…";try{const s=await request("/admin/ebook-orders/sample-readiness");$("sampleStatus").textContent=s.available+" onaylı İngilizce tarif / "+s.required+" gerekli. "+(s.ready?"Numune için yeterli kaynak var; PDF henüz üretilmedi.":"Yeterli doğrulanmış tarif yok; eksik tarifler oluşturulmadı.");}catch(e){$("sampleStatus").textContent=e.message;}finally{b.disabled=false;}};
load();
})();
