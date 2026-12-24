import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {approvedDownloadUrl,publicIPv4,publishedVideoFile} from "./public-recipe-video.mjs";
test("archive download accepts documented HTTPS TOS only and rejects private networks",()=>{
 assert.equal(approvedDownloadUrl("https://bucket.tos-ap-southeast-1.bytepluses.com/a?sig=x").hostname,"bucket.tos-ap-southeast-1.bytepluses.com");
 for(const u of ["http://bucket.tos-ap-southeast-1.bytepluses.com/a","https://127.0.0.1/a","https://bucket.tos-ap-southeast-1.bytepluses.com.evil.com/a","https://user@bucket.tos-ap-southeast-1.bytepluses.com/a","https://bucket.tos-ap-southeast-1.bytepluses.com:444/a"])assert.throws(()=>approvedDownloadUrl(u));
 for(const ip of ["127.0.0.1","10.1.2.3","169.254.169.254","192.168.1.1","172.16.0.1","100.64.0.1","::1","198.18.0.1"])assert.equal(publicIPv4(ip),false);
 assert.equal(publicIPv4("8.8.8.8"),true);
});
test("public video serves only published enabled recipe with matching non-cancelled completed archive",t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),"nili-public-video-"));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const id="12345678-1234-1234-1234-123456789abc",recipe={id:"ai-production-"+id,productionId:id,status:"approved",publishEnabled:true};
 const item={id,state:"published",publication:{id:recipe.id},localVideo:true};
 const file=path.join(directory,id+".mp4");fs.writeFileSync(file,"fixture");
 const check=(r=recipe,i=item,key=id)=>publishedVideoFile({id:key,recipes:[r],state:{batches:[{items:[i]}]},directory});
 assert.equal(check(),file);
 assert.equal(check({...recipe,publishEnabled:false}),null);
 assert.equal(check(recipe,{...item,state:"review"}),null);
 assert.equal(check(recipe,{...item,videoCancelled:true}),null);
 assert.equal(check(recipe,{...item,recipeCancelled:true}),null);
 assert.equal(check(recipe,{...item,localVideo:false}),null);
 assert.equal(check(recipe,{...item,publication:{id:"other"}}),null);
 assert.equal(check(recipe,item,"../private"),null);
 fs.unlinkSync(file);fs.symlinkSync("/etc/passwd",file);assert.equal(check(),null);
});
