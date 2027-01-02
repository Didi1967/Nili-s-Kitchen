import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {validateEbookOrder,createEbookOrderStore,registerEbookOrderRoutes} from "./ebook-orders.mjs";
const pool=Array.from({length:60},(_,i)=>({id:"nili-"+i,title:"Recipe "+i}));
const body={lang:"en",size:"50",name:"Demo",email:"demo@example.invalid",title:"My book",confirmed:true,recipeIds:pool.slice(0,50).map(r=>r.id)};
const selection=()=>validateEbookOrder(body,pool);
const quote={amountMinor:1250,currency:"USD"};
function fixture(t){const directory=fs.mkdtempSync(path.join(os.tmpdir(),"nk-order-test-"));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));return createEbookOrderStore({directory});}
const paid=(o,tx="tx-1")=>({...quote,orderId:o.id,status:"paid",provider:"test-only",transactionId:tx});
test("exact unique approved recipe set and confirmed customer information",()=>{
 assert.equal(selection().recipes.length,50);assert.equal(selection().recipes[0].title,"Recipe 0");
 for(const b of [{...body,recipeIds:body.recipeIds.slice(1)},{...body,recipeIds:[...body.recipeIds.slice(1),"nili-1"]},{...body,recipeIds:[...body.recipeIds.slice(1),"not-approved"]},{...body,confirmed:false},{...body,email:"bad"},{...body,lang:"invalid"}])assert.throws(()=>validateEbookOrder(b,pool));
});
test("quote validation and payment identity, currency, amount, status",t=>{
 const s=fixture(t);assert.throws(()=>s.create(selection(),{amountMinor:0,currency:"USD"}));const o=s.create(selection(),quote);
 assert.throws(()=>s.beginProduction(o.id));
 for(const p of [{...paid(o),amountMinor:1},{...paid(o),currency:"EUR"},{...paid(o),orderId:"other"},{...paid(o),status:"pending"}])assert.throws(()=>s.recordVerifiedPayment(o.id,p));
 assert.equal(s.read(o.id).status,"awaiting_payment");
 assert.equal(s.recordVerifiedPayment(o.id,paid(o)).status,"paid");
 assert.equal(s.recordVerifiedPayment(o.id,paid(o)).status,"paid");
 const second=s.create(selection(),quote);assert.throws(()=>s.recordVerifiedPayment(second.id,paid(second)));
});
test("single approval, one active job, guarded token and no automatic duplicate delivery",t=>{
 const s=fixture(t),o=s.create(selection(),quote),second=s.create(selection(),quote);
 s.recordVerifiedPayment(o.id,paid(o));s.recordVerifiedPayment(second.id,paid(second,"tx-2"));
 assert.throws(()=>s.beginDelivery(o.id));assert.equal(s.beginProduction(o.id).status,"producing");assert.throws(()=>s.beginProduction(o.id));assert.throws(()=>s.beginProduction(second.id));
 const token=s.beginDelivery(o.id);assert.equal(s.authorizeDownload(o.id,token),true);assert.equal(s.authorizeDownload(o.id,"x".repeat(43)),false);assert.equal(s.adminView(s.read(o.id)).deliveryTokenHash,undefined);
 assert.equal(s.finishDelivery(o.id,true).status,"delivered");assert.throws(()=>s.beginProduction(o.id));assert.equal(s.beginProduction(second.id).status,"producing");
});
test("production failure allows authorized retry, uncertain delivery requires review",t=>{
 const s=fixture(t),o=s.create(selection(),quote);s.recordVerifiedPayment(o.id,paid(o));s.beginProduction(o.id);
 assert.equal(s.productionFailed(o.id,"test").status,"production_failed");s.beginProduction(o.id);s.beginDelivery(o.id);
 assert.equal(s.finishDelivery(o.id,false).status,"delivery_review");assert.throws(()=>s.beginProduction(o.id));
});
test("missing adapters fail closed, no public payment confirmation, admin routes authenticated",async t=>{
 const s=fixture(t),routes=new Map(),admin=()=>{};const app={get:(p,...h)=>routes.set("GET "+p,h),post:(p,...h)=>routes.set("POST "+p,h)};
 registerEbookOrderRoutes(app,{store:s,getPool:()=>pool,requireAdmin:admin});
 const res={code:200,status(code){this.code=code;return this;},json(data){this.data=data;return this;}};
 await routes.get("GET /ebook-orders/config")[0]({},res);assert.equal(res.data.checkoutEnabled,false);
 await routes.get("POST /ebook-orders")[0]({body},res);assert.equal(res.code,503);assert.equal(s.list().length,0);
 assert.equal(routes.get("GET /admin/ebook-orders")[0],admin);assert.equal(routes.get("POST /admin/ebook-orders/:id/approve")[0],admin);
 assert.equal([...routes.keys()].some(x=>x.includes("/payment")),false);
});
