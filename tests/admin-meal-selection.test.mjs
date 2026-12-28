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
