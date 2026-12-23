// Mount only behind the existing /admin authentication middleware.
export function mountAiRoutes(app,{videoQueue,videoProvider,recipeClient}){
  const wrap=fn=>async(req,res)=>{
    try{res.json(await fn(req));}
    catch{res.status(400).json({error:"AI request could not be completed"});}
  };
  app.get("/admin/ai/config",wrap(()=>({video:videoProvider.configured(),recipe:recipeClient.configured()})));
  app.get("/admin/ai/videos",wrap(()=>({jobs:videoQueue.list()})));
  app.post("/admin/ai/videos",wrap(req=>videoQueue.enqueue(req.body?.prompt)));
  app.post("/admin/ai/videos/:id/submit",wrap(req=>videoQueue.submit(req.params.id)));
  app.post("/admin/ai/videos/:id/refresh",wrap(req=>videoQueue.refresh(req.params.id)));
  app.post("/admin/ai/videos/:id/cancel",wrap(req=>videoQueue.cancel(req.params.id)));
  app.post("/admin/ai/recipe-draft",wrap(req=>recipeClient.generate(req.body)));
}
