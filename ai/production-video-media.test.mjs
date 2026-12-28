import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {createProductionVideoMedia} from "./production-video-media.mjs";
import {productionErrorCode} from "./production-routes.mjs";
const mp4=Buffer.from("0000ftypabcd");
function fixture(t,video,formatDuration){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-media-duration-"));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const probes=[];
 const media=createProductionVideoMedia(dir,{probe:async()=>({stdout:JSON.stringify({format:{duration:formatDuration},streams:[{codec_type:"video",width:720,height:1280,...video}]})}),extract:async(_,args)=>{probes.push(Number(args[args.indexOf("-ss")+1]));fs.writeFileSync(args.at(-1),"cover");}});
 return {dir,media,probes};
}
for(const duration of [0.1,8,10,30,120,3600])test("original "+duration+" second vertical MP4 accepted without conversion",async t=>{
 const {media,probes}=fixture(t,{duration:String(duration)},String(duration+0.026667)),id=randomUUID();
 assert.deepEqual(await media.store(id,mp4),{duration,ratio:"9:16"});
 assert.deepEqual(fs.readFileSync(media.videoPath(id)),mp4);
 assert.equal(probes[0],Number(Math.max(0,duration-0.15).toFixed(6)));
 assert.deepEqual(media.status(id),{video:true,cover:true});
 fs.rmSync(media.coverPath(id));await media.recoverCover(id);assert.equal(probes[1],probes[0]);
});
test("fallback container duration used if picture stream duration unknown",async t=>{
 const {media,probes}=fixture(t,{},10);assert.equal((await media.store(randomUUID(),mp4)).duration,10);assert.equal(probes[0],9.85);
});
test("rotated, landscape, malformed and nonpositive-duration MP4s remain rejected",async t=>{
 for(const [video,duration] of [[{width:1280,height:720},10],[{side_data_list:[{rotation:90}]},10],[{width:100,height:178},10],[{},0],[{},null]]){
  const {media,probes}=fixture(t,video,duration),id=randomUUID();
  await assert.rejects(media.store(id,mp4),e=>productionErrorCode(e)==="VIDEO_FORMAT");
  assert.deepEqual(media.status(id),{video:false,cover:false});assert.equal(probes.length,0);
 }
});
