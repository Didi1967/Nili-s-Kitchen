import fs from "node:fs";
export function mountProductionRoutes(app,{studio,enabled=false,onError=()=>{},notify,photoUpload,exportBatch}){
 const wrap=fn=>async(req,res)=>{try{res.setHeader("Cache-Control","private, no-store");res.json(await fn(req));}catch{res.status(409).json({error:"Production operation blocked"});}};
 const base="/admin/ai/production";
 app.get(base,wrap(()=>({...studio.list(),enabled})));
 app.post(base+"/propose",wrap(()=>studio.propose()));
 app.post(base+"/:id/approve-dish",wrap(req=>studio.approveDish(req.params.id)));
 app.post(base+"/:id/reject",wrap(req=>studio.reject(req.params.id)));
 app.post(base+"/:id/approve-video",wrap(req=>studio.approveVideo(req.params.id)));
 if(photoUpload) app.post(base+"/:id/photo",photoUpload,wrap(req=>studio.attachPhoto(req.params.id,req.file?.buffer)));
 app.get(base+"/:id/photo",(req,res)=>{try{
  const file=studio.photoFile(req.params.id);res.setHeader("Cache-Control","private, no-store");res.type("image/jpeg").send(fs.readFileSync(file));
 }catch{res.sendStatus(404);}});
 if(exportBatch)app.get(base+"/export/:date",(req,res)=>{try{
  const date=req.params.date;if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("Invalid date");
  res.setHeader("Cache-Control","private, no-store");res.attachment("Nili-Yeni-Tarif-"+date+".xlsx").send(exportBatch(date));
 }catch{res.sendStatus(404);}});
 let active=false;
 async function tick(){if(active||!enabled)return;active=true;try{
  const now=new Date();
  const hour=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Almaty",hour:"2-digit",hourCycle:"h23"}).format(now);
  const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty"}).format(now);
  if(hour==="08"&&!studio.list().batches.some(b=>b.date===date)&&attemptedDate!==date){attemptedDate=date;try{await studio.propose();}catch{onError("Daily proposal blocked");}}
  if(notify)await studio.notifyPending(notify);
  await studio.tick();
  if(notify)await studio.notifyPending(notify);
 }catch{onError("Production scheduler blocked");}finally{active=false;}}
 let attemptedDate="";
 const timer=setInterval(tick,60000);timer.unref();
 return ()=>clearInterval(timer);
}
