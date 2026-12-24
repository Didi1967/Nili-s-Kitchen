(() => {
  const labels={tr:"Hazırlanış videosu",en:"Cooking video",de:"Kochvideo",fr:"Vidéo de préparation",es:"Vídeo de preparación",pt:"Vídeo da preparação",ru:"Видео приготовления",ar:"فيديو التحضير",ja:"調理動画",zh:"烹饪视频"};
  window.attachPublishedProductionVideo=async(container,recipe,apiBase,lang)=>{
    const match=[recipe?.sourceId,recipe?.id].map(v=>String(v||"").match(/^(?:nili-)?ai-production-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/)).find(Boolean);
    if(!match||!container||!apiBase)return;
    const hero=container.querySelector(".recipe-detail-hero,.recipe-card-viewer-stage");
    if(!hero)return;
    const url=String(apiBase).replace(/\/$/,"")+"/public-production-video/"+match[1];
    try{
      const response=await fetch(url,{method:"HEAD",cache:"no-store"});
      if(!response.ok||!hero.isConnected||!container.contains(hero))return;
      const figure=document.createElement("figure");figure.style.cssText="margin:0;flex:0 1 220px;min-width:0;max-width:100%;align-self:center;";
      const video=document.createElement("video");video.src=url;video.controls=true;video.preload="none";video.playsInline=true;video.style.cssText="display:block;width:100%;max-width:220px;aspect-ratio:9/16;object-fit:contain;background:#171717;border-radius:12px";
      const caption=document.createElement("figcaption");caption.textContent=labels[lang]||labels.en;caption.style.cssText="font-size:.85rem;text-align:center;margin-top:.4rem";
      video.setAttribute("aria-label",caption.textContent);figure.append(video,caption);
      const wrap=document.createElement("div");wrap.style.cssText="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:16px;min-width:0";
      hero.before(wrap);hero.style.flex="1 1 220px";hero.style.minWidth="0";wrap.append(hero,figure);
    }catch{/* Existing recipe remains usable even without video. */}
  };
})();
