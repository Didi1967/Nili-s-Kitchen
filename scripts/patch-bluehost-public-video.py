#!/usr/bin/env python3
"""Build a minimal, byte-preserving frontend update on the owner's confirmed Bluehost baseline."""
import argparse, hashlib, pathlib, stat, time, zipfile
EXPECTED={
 "index.html":"4134b3df0508b6af887a3c76fcaa349799af0647ee38e2c847875953b7724dbd",
 "app.js":"07e29c8a81b2d9a6a7e38e6a7c7ba9bf04f6969295495eeedd71b59234d9aee7",
 "world-cuisines.html":"5de18655c27d4a245fa1417d34c91c69d63e7e7f7b40a004a45d18ba49531974",
 "world-cuisines.js":"da7bc9609ab78d4870d392afd2219d1532bf4e0623b5896acd45708de8187454",
}
ADMIN_V7="3b624189e6d39c9b22a26936b16d00b92b53f7e77e3ed2c570bb58344e650ede"
def sha(b):return hashlib.sha256(b).hexdigest()
def replace_exact(b,old,new,count=1):
 if b.count(old)!=count:raise ValueError("Unexpected anchor count")
 return b.replace(old,new)
def patch(src,prior_zip,helper,out):
 data={f:(src/f).read_bytes() for f in EXPECTED}
 for f,b in data.items():
  if sha(b)!=EXPECTED[f]:raise ValueError(f"Baseline mismatch: {f}")
 for f,old,new in [("index.html",b'app.js?v=3166',b'app.js?v=3170'),("world-cuisines.html",b'world-cuisines.js?v=80',b'world-cuisines.js?v=82')]:
  anchor=b'<script src="'+old+b'" defer></script>'
  replacement=b'<script src="recipe-production-video.js?v=1" defer></script>\n<script src="'+new+b'" defer></script>'
  data[f]=replace_exact(data[f],anchor,replacement)
 for f,end_marker,anchor,call in [
  ("app.js",b"/* Legacy modal markup",b'  if(recipeFullPage){\n    recipeFullPage.setAttribute("aria-hidden", "false");\n  }',b"  window.attachPublishedProductionVideo?.(recipeFullPageBody,recipe,window.API_BASE,currentLang);\n"),
  ("world-cuisines.js",b"function closeModal()",b'  $("recipeFullPage").setAttribute("aria-hidden","false");\n  document.body.classList.add("recipe-full-page-open");',b"  window.attachPublishedProductionVideo?.(recipePageBody,recipe,API_BASE,lang);\n"),
 ]:
  b=data[f];start=b.index(b"async function openRecipe(");end=b.index(end_marker,start)
  middle=replace_exact(b[start:end],anchor,call+anchor,2)
  data[f]=b[:start]+middle+b[end:]
  # Prove no source bytes other than the intended inserts were changed.
  assert data[f].replace(call,b"")==b
 with zipfile.ZipFile(prior_zip) as z:
  admin=z.read("admin.html")
 if sha(admin)!=ADMIN_V7:raise ValueError("Expected verified Admin v7 candidate")
 data["admin.html"]=admin
 data["recipe-production-video.js"]=helper.read_bytes()
 out.parent.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
  for f,b in data.items():
   info=zipfile.ZipInfo(f,date_time=time.localtime()[:6])
   info.create_system=3
   info.external_attr=(stat.S_IFREG | 0o644)<<16
   info.compress_type=zipfile.ZIP_DEFLATED
   z.writestr(info,b)
 with zipfile.ZipFile(out) as z:
  assert z.testzip() is None and all(z.read(f)==b for f,b in data.items())
  assert all(stat.S_ISREG(v.external_attr>>16) and stat.S_IMODE(v.external_attr>>16)==0o644 for v in z.infolist())
 for f,b in data.items(): print(f,sha(b))
if __name__=="__main__":
 p=argparse.ArgumentParser();p.add_argument("source",type=pathlib.Path);p.add_argument("previous_zip",type=pathlib.Path);p.add_argument("helper",type=pathlib.Path);p.add_argument("output",type=pathlib.Path);args=p.parse_args()
 patch(args.source,args.previous_zip,args.helper,args.output)
