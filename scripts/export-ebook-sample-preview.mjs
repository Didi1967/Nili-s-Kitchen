// Generate a static, mobile-friendly reader from the exact reviewed PDF. No website writes.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {readerHtml} from "../ebook-reader-package.mjs";
const [pdf,output,app="/opt/projects/niliskitchen"]=process.argv.slice(2);
if(!pdf||!output||!path.isAbsolute(output)||fs.existsSync(output))throw Error("Usage: input.pdf /absolute/new-output-directory [app] (never overwrites)");
const info=execFileSync("pdfinfo",[pdf],{encoding:"utf8"});
if(!/^Pages:\s+62\s*$/m.test(info))throw Error("Expected reviewed 62-page sample");
const sharp=createRequire(path.join(path.resolve(app),"package.json"))("sharp");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"nili-sample-preview-"));
try{
 const pages=[];
 for(let i=1;i<=62;i++){
  const name="page-"+String(i).padStart(3,"0")+".webp",base=path.join(temp,"raster");
  execFileSync("pdftoppm",["-f",String(i),"-l",String(i),"-scale-to-x","1500","-scale-to-y","-1","-singlefile","-png",pdf,base],{stdio:"ignore",timeout:60000});
  await sharp(base+".png").webp({quality:86}).toFile(path.join(temp,name));fs.rmSync(base+".png");pages.push(name);
 }
 const manifest={version:2,language:"en",recipeCount:50,pageCount:62,pdfSHA256:createHash("sha256").update(fs.readFileSync(pdf)).digest("hex"),pages};
 fs.writeFileSync(path.join(temp,"manifest.json"),JSON.stringify(manifest,null,2));
 const template=fs.readFileSync(fileURLToPath(new URL("../ebook-reader.html",import.meta.url)),"utf8");
 fs.writeFileSync(path.join(temp,"index.html"),readerHtml(template,pages));
 // Offline test/delivery is one HTML file; no image directory, web service, or PDF required.
 const embedded=pages.map(name=>"data:image/webp;base64,"+fs.readFileSync(path.join(temp,name)).toString("base64"));
 fs.writeFileSync(path.join(temp,"Nili-Kitchen-Interactive-Book.html"),readerHtml(template,embedded));
 fs.mkdirSync(output,{mode:0o755});
 for(const name of [...pages,"manifest.json","index.html","Nili-Kitchen-Interactive-Book.html"]){fs.copyFileSync(path.join(temp,name),path.join(output,name),fs.constants.COPYFILE_EXCL);fs.chmodSync(path.join(output,name),0o644);}
 console.log(JSON.stringify({output,pages:pages.length,reader:path.join(output,"index.html"),offline:path.join(output,"Nili-Kitchen-Interactive-Book.html"),pdfSHA256:manifest.pdfSHA256}));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
