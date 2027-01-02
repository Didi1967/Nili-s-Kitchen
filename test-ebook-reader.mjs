import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {readerHtml} from "./ebook-reader-package.mjs";
const template=fs.readFileSync(new URL("./ebook-reader.html",import.meta.url),"utf8");
const names=Array.from({length:62},(_,i)=>"page-"+String(i+1).padStart(3,"0")+".webp");
function mock(html){
 const nodes=new Map(),callbacks=[];
 const element=()=>({hidden:false,disabled:false,src:"",clientWidth:350,clientHeight:600,scrollLeft:0,scrollTop:0,style:{setProperty(k,v){this[k]=v}},classList:{toggle(k,v){this[k]=v}},setAttribute(){},append(){},remove(){},addEventListener(k,fn){this[k]=fn},blur(){this.change?.()}});
 const get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
 get("book-data").textContent=html.match(/<script id="book-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
 const ctx={document:{getElementById:get,createElement:element,addEventListener(){}},window:{addEventListener(){}},Image:class{set src(v){this._src=v;queueMicrotask(()=>this.onload?.())}get src(){return this._src}},getComputedStyle:()=>({paddingLeft:"8",paddingRight:"8",paddingTop:"8",paddingBottom:"8"}),setTimeout:fn=>callbacks.push(fn),console,Map,JSON,Math,Number,Promise};
 vm.runInNewContext(html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1],ctx);
 return {get,finish:()=>{while(callbacks.length)callbacks.shift()()}};
}
const tick=()=>new Promise(r=>setImmediate(r));
test("62-page online and offline books assemble as one-page reader, no PDF link",()=>{
 const online=readerHtml(template,names),offline=readerHtml(template,["data:image/webp;base64,UklGRg=="]);
 assert.match(online,/page-062\.webp/);assert.match(offline,/data:image\/webp;base64,UklGRg==/);assert.doesNotMatch(online,/\.pdf/);
 assert.throws(()=>readerHtml(template,["https://example.com/x.webp"]));assert.throws(()=>readerHtml(template,[]));
});
test("reader opens cover, next/previous and jump work; zoom max and fit reset",async()=>{
 const {get,finish}=mock(readerHtml(template,names));await tick();
 assert.equal(get("page").src,names[0]);assert.equal(get("prev").disabled,true);
 get("next").onclick();await tick();finish();assert.equal(get("page").src,names[1]);assert.equal(get("count").value,2);
 get("prev").onclick();await tick();finish();assert.equal(get("page").src,names[0]);
 get("count").value=62;get("count").change();await tick();finish();assert.equal(get("page").src,names[61]);assert.match(get("next").textContent,/Back to cover/);
 get("plus").onclick();assert.equal(get("fit").textContent,"150%");assert.equal(get("reader").classList.zoom,true);
 get("plus").onclick();assert.equal(get("fit").textContent,"200%");get("fit").onclick();assert.equal(get("fit").textContent,"100%");assert.equal(get("reader").classList.zoom,false);
 get("next").onclick();await tick();finish();assert.equal(get("page").src,names[0]);
});
