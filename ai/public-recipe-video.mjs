import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import {lookup} from "node:dns/promises";
import {isIPv4} from "node:net";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX=40*1024*1024;
// Only documented public BytePlus TOS endpoints, not arbitrary signed URLs or redirects.
export function approvedDownloadUrl(raw){
 const u=new URL(raw);
 const allowedHost=/^(?:[a-z0-9-]+\.)?tos(?:-s3)?-[a-z0-9-]+\.bytepluses\.com(?:\.cn)?$/.test(u.hostname)
  || u.hostname==="ark-acg-ap-southeast-1.tos-ap-southeast-1.volces.com";
 if(u.protocol!=="https:"||u.username||u.password||u.port||!allowedHost)throw Error("Video archive download unavailable");
 return u;
}
export function publicIPv4(ip){
 if(!isIPv4(ip))return false;
 const [a,b,c]=ip.split(".").map(Number);
 return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&(b===0||b===168||(b===88&&c===99)))||(a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113));
}
export async function downloadProviderVideo(raw){return downloadUrl(approvedDownloadUrl(raw));}
// Runway documents a CloudFront distribution; reject other hosts and redirects.
export function approvedRunwayUrl(raw){
 const u=new URL(raw);
 if(u.protocol!=="https:"||u.username||u.password||u.port||u.hostname!=="dnznrvs05pmza.cloudfront.net")throw Error("Runway archive host unavailable");
 return u;
}
export async function downloadRunwayVideo(raw){return downloadUrl(approvedRunwayUrl(raw));}
async function downloadUrl(u){
 const records=await lookup(u.hostname,{all:true,family:4});
 if(!records.length||records.some(r=>!publicIPv4(r.address)))throw Error("Video archive download unavailable");
 // Pin the checked IPv4 address while retaining normal TLS hostname validation.
 const address=records[0].address;
 return new Promise((resolve,reject)=>{
  let timer;const fail=()=>{clearTimeout(timer);reject(Error("Video archive download unavailable"));};
  const req=https.get(u,{agent:false,family:4,lookup:(_host,opts,cb)=>opts.all?cb(null,[{address,family:4}]):cb(null,address,4)},res=>{
   if(res.statusCode!==200||Number(res.headers["content-length"]||0)>MAX){res.destroy();fail();return;}
   const chunks=[];let length=0;
   res.on("data",chunk=>{length+=chunk.length;if(length>MAX){res.destroy();fail();}else chunks.push(chunk);});
   res.on("error",fail);res.on("aborted",fail);
   res.on("end",()=>{clearTimeout(timer);if(length<=MAX)resolve(Buffer.concat(chunks));else fail();});
  });
  req.on("error",fail);timer=setTimeout(()=>{req.destroy();fail();},60000);
 });
}
// Only published, enabled recipes whose approved production record owns this private MP4.
export function publishedVideoFile({id,recipes,state,directory}){
 if(!UUID.test(id))return null;
 const r=recipes.find(x=>x.id==="ai-production-"+id&&x.productionId===id&&x.status==="approved"&&x.publishEnabled!==false);
 if(!r)return null;
 const i=state.batches.flatMap(b=>b.items).find(x=>x.id===id&&x.state==="published"&&x.publication?.id===r.id&&x.localVideo&&!x.videoCancelled&&!x.recipeCancelled);
 if(!i)return null;
 const file=path.join(directory,id+".mp4");
 try{const st=fs.lstatSync(file);return st.isFile()&&st.size>0&&st.size<=MAX?file:null;}catch{return null;}
}
