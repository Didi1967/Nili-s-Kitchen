import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../admin.html',import.meta.url),'utf8');
test('independent meal selection and ordered request',()=>{
 class Element {constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.style={};this.value='';} get childElementCount(){return this.children.length;} append(...x){this.children.push(...x);} replaceChildren(...x){this.children=x;} setAttribute(){}}
 const selection=new Element('div'),status=new Element('p'),requests=[];
 const ctx={selection,status,node:(t,s)=>new Element(t,s),choices:[{name:'Italy',code:'IT'},{name:'France',code:'FR'}],foodTypes:['Main','Dessert'],countryNames:{of:x=>x},startChatRequest:x=>requests.push(JSON.parse(JSON.stringify(x)))};
 const start=html.indexOf('function buildSelection(){'),end=html.indexOf('el("productionChatRequest").onclick',start);
 assert.ok(start>=0&&end>start);
 vm.runInNewContext(html.slice(start,end)+'\nbuildSelection();',ctx);
 const [,country,type,add,list,submit]=selection.children;
 assert.equal(submit.disabled,true);
 add.onclick();assert.equal(submit.disabled,true);
 country.value='IT';type.value='Main';add.onclick();
 country.value='FR';type.value='Dessert';add.onclick();
 submit.onclick();assert.deepEqual(requests[0],[{country:'IT',type:'Main'},{country:'FR',type:'Dessert'}]);
 list.children[1].children[1].onclick();
 submit.onclick();assert.deepEqual(requests[1],[{country:'FR',type:'Dessert'}]);
 for(let i=0;i<29;i++){country.value='IT';type.value='Main';add.onclick();}
 assert.equal(add.disabled,true);
 assert.match(html,/const mealText=.*meals\.map/);
});

test('bridge button triggers server retry rather than opening file chooser; local mode still opens it',async()=>{
 const start=html.indexOf('async function importGitHubPackage('),end=html.indexOf('el("productionPackageFiles").onchange',start);
 assert.ok(start>=0&&end>start);
 const btn={textContent:'GitHub’dan al'},file={click(){opened++;}},status={textContent:''};let opened=0,requested=[],loaded=0;
 const ctx={el:id=>id==='productionPackage'?btn:file,status,latestData:{chatMode:true,bridge:{enabled:true,configured:true}},run:fn=>{ctx.pending=fn();},req:async(route,options)=>{requested.push([route,options]);return {json:async()=>route==='/bridge/retry'?{state:'checking'}:{bridge:{state:'ready'}}};},load:async()=>{loaded++},setInterval:()=>0,clearInterval:()=>{},setTimeout:fn=>fn()};
 vm.runInNewContext(html.slice(start,end),ctx);
 btn.onclick();await ctx.pending;assert.equal(opened,0);assert.equal(requested[0][0],'/bridge/retry');assert.equal(requested[0][1].method,'POST');assert.equal(loaded,1);assert.match(status.textContent,/GitHub paketi alındı/);assert.equal(btn.disabled,false);
 ctx.latestData={chatMode:true,bridge:{enabled:false}};btn.onclick();assert.equal(opened,1);
 ctx.latestData={chatMode:true,bridge:{enabled:true,configured:false}};btn.onclick();assert.equal(opened,1);
});
test('generated chat request includes selective explicit approval and no unwanted photo transfer',()=>{
 const start=html.indexOf('function startChatRequest(meals)'),end=html.indexOf('async function copyTextFromField',start);
 let request;
 vm.runInNewContext(html.slice(start,end)+'\nstartChatRequest([{country:"FR",type:"Et yemeği"},{country:"DE",type:"Atıştırmalık"}]);',{almatyDate:()=>"2026-12-28",latestData:{batches:[],bridge:{enabled:true,repo:"owner/private",conversationUrl:"https://chatgpt.com/"}},countryNames:{of:c=>c},showRequest:s=>{request=s;}});
 assert.match(request,/varsayılan olarak boş/);assert.match(request,/Seçilen yemekleri GitHub’a aktar/);assert.match(request,/seçilmeyen yemekler ve fotoğraflar aktarılmayacak/);assert.match(request,/appendToDay=true, replaceUnapproved=false/);assert.match(request,/açıkça onay vermeden hiçbir aktarım yapma/);assert.match(request,/FR.*DE/);
});
