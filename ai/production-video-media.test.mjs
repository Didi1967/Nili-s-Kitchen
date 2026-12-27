import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {createProductionVideoMedia} from "./production-video-media.mjs";
test("silent fixture 8s vertical MP4 and its actual closing frame are stored atomically",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-video-media-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const src=path.join(dir,"fixture.mp4");
 execFileSync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","color=c=red:s=360x640:r=24","-t","8","-an","-c:v","libx264","-pix_fmt","yuv420p",src]);
 const media=createProductionVideoMedia(path.join(dir,"saved"));const id="12345678-1234-1234-1234-123456789abc";
 assert.deepEqual(await media.store(id,fs.readFileSync(src)),{duration:8,ratio:"9:16"});
 assert.deepEqual(fs.readFileSync(media.videoPath(id)),fs.readFileSync(src));assert.ok(fs.statSync(media.coverPath(id)).size>0);
 assert.deepEqual(media.status(id),{video:true,cover:true});const firstCover=fs.readFileSync(media.coverPath(id));fs.unlinkSync(media.coverPath(id));assert.deepEqual(media.status(id),{video:true,cover:false});await media.recoverCover(id);assert.deepEqual(fs.readFileSync(media.videoPath(id)),fs.readFileSync(src));assert.deepEqual(fs.readFileSync(media.coverPath(id)),firstCover);
 await assert.rejects(media.store(id,fs.readFileSync(src)),/already stored/);
 await assert.rejects(media.store("12345678-1234-1234-1234-123456789abd",Buffer.from("bogus")),/Invalid MP4/);
 const wrong=path.join(dir,"wrong.mp4");execFileSync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","color=c=red:s=360x640:r=24","-t","5","-an","-c:v","libx264","-pix_fmt","yuv420p",wrong]);
 const other="12345678-1234-1234-1234-123456789abd";await assert.rejects(media.store(other,fs.readFileSync(wrong)),/Video must be 8 seconds/);
 assert.equal(fs.existsSync(media.videoPath(other)),false);
});

test("legacy FFprobe stream metadata rejects rotated videos without archive writes",async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-video-legacy-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const id="12345678-1234-1234-1234-123456789abc",bytes=Buffer.from("0000ftyp0000");
 for(const extra of [{tags:{rotate:"90"}},{side_data_list:[{rotation:-90}]},{tags:{rotate:"invalid"}},{width:undefined}]){
  const media=createProductionVideoMedia(dir,{probe:async(bin,args)=>{
   assert.equal(bin,"ffprobe");assert.ok(args.includes("-show_streams"));assert.ok(args.includes("-show_format"));assert.ok(!args.includes("-show_entries"));
   return {stdout:JSON.stringify({format:{duration:"8",format_name:"mov,mp4"},streams:[{codec_type:"video",width:360,height:640,...extra}]})};
  },extract:async()=>assert.fail("Rejected video must not extract a frame")});
  await assert.rejects(media.store(id,bytes),/Video must be 8 seconds/);
  assert.deepEqual(fs.readdirSync(dir),[]);
 }
});
test("retry retires old MP4 and cover without deletion and can roll back",t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"nili-retire-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const id="12345678-1234-1234-1234-123456789abc",media=createProductionVideoMedia(dir);
 fs.writeFileSync(media.videoPath(id),"old video");fs.writeFileSync(media.coverPath(id),"old cover");
 const retired=media.retire(id);assert.equal(fs.existsSync(media.videoPath(id)),false);
 assert.equal(fs.readFileSync(path.join(dir,"history",retired.id,id+".mp4"),"utf8"),"old video");
 retired.rollback();assert.equal(fs.readFileSync(media.videoPath(id),"utf8"),"old video");assert.equal(fs.readFileSync(media.coverPath(id),"utf8"),"old cover");
});
