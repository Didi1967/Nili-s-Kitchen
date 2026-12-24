export function mountProductionRoutes(app,{studio,enabled=false,onError=()=>{}}){
 const wrap=fn=>async(req,res)=>{try{res.json(await fn(req));}catch{res.status(409).json({error:"Production operation blocked"});}};
 const base="/admin/ai/production";
 app.get(base,wrap(()=>studio.list()));
 app.post(base+"/propose",wrap(()=>studio.propose()));
 app.post(base+"/:id/approve-dish",wrap(req=>studio.approveDish(req.params.id)));
 app.post(base+"/:id/reject",wrap(req=>studio.reject(req.params.id)));
 app.post(base+"/:id/approve-video",wrap(req=>studio.approveVideo(req.params.id)));
 let active=false;
 let attemptedDate="";
 async function tick(){if(active||!enabled)return;active=true;try{
 const hour=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Almaty",hour:"2-digit",hourCycle:"h23"}).format(new Date());
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Almaty"}).format(new Date());
 if(hour==="08"&&attemptedDate!==date){attemptedDate=date;try{await studio.propose();}catch{onError("Daily proposal blocked");}}
 await studio.tick();
 }catch{onError("Production scheduler blocked");}finally{active=false;}}
 const timer=setInterval(tick,60000);timer.unref();
 return ()=>clearInterval(timer);
}
