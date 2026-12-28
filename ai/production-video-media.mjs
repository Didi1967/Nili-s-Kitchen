import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
const exec=promisify(execFile);
export function createProductionVideoMedia(directory,{probe=exec,extract=exec}={}){
 function mediaPath(id,ext){if(!/^[0-9a-f-]{36}$/.test(id))throw Error("Invalid video identity");return path.join(directory,id+"."+ext);}
 function regularFile(p){try{const st=fs.lstatSync(p);return st.isFile()&&st.size>0;}catch{return false;}}
 function status(id){return {video:regularFile(mediaPath(id,"mp4")),cover:regularFile(mediaPath(id,"jpg"))};}
 async function validateAndExtract(source,frame){
  const result=await probe("ffprobe",["-v","error","-protocol_whitelist","file","-show_format","-show_streams","-of","json",source],{timeout:15000,maxBuffer:262144});
  const json=JSON.parse(result.stdout),video=json.streams?.find(s=>s.codec_type==="video");
  const streamDuration=Number(video?.duration),formatDuration=Number(json.format?.duration);
  const duration=Number.isFinite(streamDuration)&&streamDuration>0?streamDuration:formatDuration;
  // Full stream metadata is supported by older FFprobe versions too.
  // Rotation can be encoded as a legacy tag or display-matrix side data.
  const rotations=[video?.tags?.rotate,video?.rotation,...(video?.side_data_list??[]).map(s=>s.rotation)].filter(v=>v!==undefined&&v!==null);
  if(!video||!Number.isFinite(video.width)||!Number.isFinite(video.height)||!Number.isFinite(duration)||duration<=0||video.width<360||video.height<640||Math.abs(video.width/video.height-9/16)>0.005||rotations.some(v=>!Number.isFinite(Number(v))||Number(v)%360!==0))throw Error("Video must be vertical 9:16");
  // Seek close to the end of the picture stream, not the possibly longer audio track.
  // No duration maximum or target: keep the original MP4 bytes intact.
  const seek=Math.max(0,duration-0.15).toFixed(6);
  await extract("ffmpeg",["-nostdin","-v","error","-protocol_whitelist","file","-ss",seek,"-i",source,"-map","0:v:0","-frames:v","1","-q:v","2",frame],{timeout:15000,maxBuffer:32768});
  if(!fs.statSync(frame).size)throw Error("Missing final frame");
  return {duration,ratio:"9:16"};
 }
 async function recoverCover(id){
  const source=mediaPath(id,"mp4"),cover=mediaPath(id,"jpg");
  if(!regularFile(source))throw Error("Video archive required");
  if(regularFile(cover))return;
  if(fs.existsSync(cover))throw Error("Video archive required");
  const frame=cover+"."+randomUUID()+".jpg";
  try{await validateAndExtract(source,frame);fs.chmodSync(frame,0o600);fs.linkSync(frame,cover);}
  finally{fs.rmSync(frame,{force:true});}
 }
 async function store(id,bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length<12||bytes.length>40*1024*1024||bytes.subarray(4,8).toString("ascii")!=="ftyp")throw Error("Invalid MP4");
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const target=mediaPath(id,"mp4"),cover=mediaPath(id,"jpg");
  if(fs.existsSync(target)||fs.existsSync(cover))throw Error("Video already stored");
  const temp=target+"."+randomUUID()+".mp4",frame=cover+"."+randomUUID()+".jpg";
  let videoCreated=false,coverCreated=false,metadata;
  try{
   fs.writeFileSync(temp,bytes,{mode:0o600,flag:"wx"});
   metadata=await validateAndExtract(temp,frame);
   fs.chmodSync(frame,0o600);fs.linkSync(temp,target);videoCreated=true;fs.linkSync(frame,cover);coverCreated=true;
  }catch(error){if(videoCreated)fs.rmSync(target,{force:true});if(coverCreated)fs.rmSync(cover,{force:true});throw error;}
  finally{fs.rmSync(temp,{force:true});fs.rmSync(frame,{force:true});}
  return metadata;
 }
 function retire(id){
  const files=[mediaPath(id,"mp4"),mediaPath(id,"jpg")];
  if(files.some(f=>!fs.lstatSync(f).isFile()))throw Error("Video archive required");
  const history=path.join(directory,"history"),archiveId=randomUUID(),target=path.join(history,archiveId);
  fs.mkdirSync(history,{recursive:true,mode:0o700});fs.mkdirSync(target,{mode:0o700});
  const moved=[];
  const rollback=()=>{for(const [a,b] of moved.reverse())fs.renameSync(b,a);fs.rmdirSync(target);};
  try{for(const a of files){const b=path.join(target,path.basename(a));fs.renameSync(a,b);moved.push([a,b]);}}catch(e){rollback();throw e;}
  return {id:archiveId,rollback};
 }
 return {store,retire,status,recoverCover,videoPath:id=>mediaPath(id,"mp4"),coverPath:id=>mediaPath(id,"jpg")};
}
