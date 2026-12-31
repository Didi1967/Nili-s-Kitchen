#!/usr/bin/env python3
"""Install the extended standard-card information and source update with guarded rollback."""
import argparse, datetime, fcntl, hashlib, json, os, re, shutil, stat, subprocess, tempfile, time, urllib.request
from pathlib import Path
APP=Path("/opt/projects/niliskitchen").resolve()
NAME="niliskitchen-api"
REPO="https://raw.githubusercontent.com/Didi1967/Nili-s-Kitchen/"
BASE={"server.js":"6055f1ebcd51059588f508536e3811c3fa51b50a","standard-recipe-card.mjs":"cec355f82f079cd00507ccb5f193c58ed47ab937","standard-card-pilot-review.mjs":"36d1ebbc26037bc2aa1ff1580d7db275248cbcc2"}
PAYLOAD={"card-info-favorites.test.mjs":"22faf32a4b05991df50bba3e4862d14c00887b5c","card-localization-validation.mjs":"a998018ed5d6f0aff7ccda66387adbba0d853bda","card-metadata-review.mjs":"2716c3430d8bae61202080f9b4f702775de2b9ae","card-metadata-review.test.mjs":"35308292c043a0f432558c7fe529be9bb03646db","card-nunito.test.mjs":"fbe457a47d140a51adc98eca1d3777ffbe77c5a8","card-photo-height.test.mjs":"69bfb0a2fe891eb9716e552890639ba2ae6b6c80","card-row-alignment.test.mjs":"386304bce060046fce1fe06927501d0a61075956","card-step-numbering.test.mjs":"cb89506adb41786b30f256d404a496851b468701","standard-card-metadata.mjs":"2018ab1fa7df8e05222d7e19b8bdb3782c0566a3","standard-card-metadata.test.mjs":"85bfdc5e5fdbf5d69c6b2fdeb23ccbec2f72c4e2","standard-card-pilot-activation.test.mjs":"e04dd66b862bc924b741baaa8c71f0dafd3b6f67","standard-card-pilot-review.mjs":"d1ae48b3817490ba6494c4f9e7a990b9d0eda771","standard-card-pilot-review.test.mjs":"5448896ac25bb6796cd31df26b09c1f3711cd8a7","standard-recipe-card.mjs":"edc49e6d082f07d8846b5a7c29b95dfdd1267c71","standard-recipe-card.test.mjs":"93a3b4ca6f82cf6ad9b61bb28c243b23642c4a73","app.js":"b70edf7fa39429ca98230120d2f0b46427a38e63","server.js":"d4717591ff60700ee6b6dc3c4250ba619a28a172","world-cuisines.js":"f11d714d1433848e9e7d2acdb90e2128bf4f4be7","admin.html":"8d4e62445d73a2aa126e429a05c5889c9fda4ce0"}
LOGO="50100398c9bb8ecb8f6a8421cd4964e4ec6e2c8a"
def fail(message): raise RuntimeError(message)
def blob(p):
 b=p.read_bytes();return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def regular(p):return p.is_file() and not p.is_symlink()
def run(args,cwd=APP,timeout=120):
 p=subprocess.run(args,cwd=cwd,timeout=timeout,capture_output=True,text=True)
 if p.returncode:fail(args[0]+" failed, exit "+str(p.returncode))
 return p.stdout
def health():
 try:
  with urllib.request.urlopen("http://127.0.0.1:3000/health",timeout=3) as r:return r.status==200
 except Exception:return False
def process():
 matches=[p for p in json.loads(run(["pm2","jlist"])) if p.get("name")==NAME]
 if len(matches)!=1:fail("PM2 process not unique")
 info=matches[0]["pm2_env"]
 if Path(info["pm_exec_path"]).resolve()!=APP/"server.js" or info.get("status")!="online":fail("Unexpected PM2 process/status")
 return info
def live_hash(name):
 p=APP/name
 if not p.exists() and not p.is_symlink():return None
 if not regular(p):fail("Unexpected file: "+name)
 return blob(p)
def inspect(*,quiet_jobs=False):
 info=process()
 if not health():fail("API health check failed")
 env=APP/".env"
 if not regular(env):fail("Missing regular .env")
 for name in ("card-localization-validation.mjs","standard-card-metadata.mjs","card-metadata-review.mjs"):
  if live_hash(name)!=PAYLOAD[name]:fail("Prerequisite mismatch: "+name)
 live={name:live_hash(name) for name in BASE}
 target={name:PAYLOAD[name] for name in BASE}
 if live not in (BASE,target):
  for name,hash_value in live.items():
   if hash_value not in (BASE[name],target[name]):fail("Live version mismatch: "+name+" "+str(hash_value))
  fail("Mixed live versions; inspect before apply")
 logo=APP/"logo-transparent.png"
 if not regular(logo) or blob(logo)!=LOGO:fail("Brand logo mismatch")
 report=Path("/root/nili-card-pilot-AXh8ld/report.json")
 if not regular(report):fail("Missing private pilot report")
 results=json.loads(report.read_text())
 if results.get("success")!=100 or results.get("planned")!=100 or len(results.get("results",[]))!=100:fail("Pilot is not complete")
 for card in results["results"]:
  name=card.get("filename","")
  if card.get("status")!="ready" or not re.fullmatch(r"(?:[0-9]{3}-[a-z]{2}|(?:resume|numbering)-NK-[0-9]{6}-[a-z]{2})\.html",name) or not regular(report.parent/name.replace(".html",".json")):fail("Incomplete pilot file")
 if not quiet_jobs:
  cardqueue=APP/"recipe-posters/generation-queue.json"
  if cardqueue.exists():
   queue=json.loads(cardqueue.read_text())
   if not isinstance(queue,list) or any(j.get("status") in ("queued","running") for j in queue):fail("Recipe card jobs active; wait before restart")
  storage=info.get("NILI_STORAGE_ROOT") or info.get("env",{}).get("NILI_STORAGE_ROOT")
  match=re.search(r"(?m)^\s*(?:export\s+)?NILI_STORAGE_ROOT\s*=\s*(.*?)\s*$",env.read_text())
  if not storage and match:storage=match.group(1).strip("'\"")
  root=Path(storage or APP)
  if not root.is_absolute():root=APP/root
  private=root/"ai-private"
  for rel in ("video-queue.json","production/production-video-queue.json"):
   p=private/rel
   if p.exists():
    data=json.loads(p.read_text())
    if not isinstance(data,list):fail("Unexpected queue format; inspect before restart")
    if any(j.get("state") in ("queued","submitting","submitted","running","uncertain") for j in data):fail("Video submission active; wait before deployment")
  p=private/"production/production-state.json"
  if p.exists():
   data=json.loads(p.read_text())
   if any(i.get("state") in ("approved","video","preparing","publishing") or i.get("previewState")=="preparing" for b in data.get("batches",[]) for i in b.get("items",[])):fail("Production process active; wait")
 return live
def atomic(p,data,original):
 fd,t=tempfile.mkstemp(prefix=".nili-standard-",dir=p.parent)
 try:
  with os.fdopen(fd,"wb") as w:
   if original:os.fchown(w.fileno(),original.st_uid,original.st_gid)
   os.fchmod(w.fileno(),stat.S_IMODE(original.st_mode) if original else 0o644)
   w.write(data);w.flush();os.fsync(w.fileno())
  os.replace(t,p)
 finally:
  if os.path.exists(t):os.unlink(t)
def wait_health():
 for _ in range(30):
  if health():
   process();return
  time.sleep(1)
 fail("API health did not recover")
def verify_card_route():
 # Unknown record must not invoke a translation or reveal any recipe data.
 from urllib.error import HTTPError
 try:
  urllib.request.urlopen("http://127.0.0.1:3000/public-standard-card/__standard_pilot_missing_20261229__?lang=tr",timeout=5)
 except HTTPError as e:
  if e.code!=404 or json.loads(e.read()).get("error")!="New standard not active":fail("Dynamic route did not respond as expected")
 else:fail("Unexpected success for missing record")
 try:
  urllib.request.urlopen("http://127.0.0.1:3000/admin/standard-card-pilot",timeout=5)
 except HTTPError as e:
  if e.code not in (401,403):fail("Pilot route authentication check failed")
 else:fail("Pilot route must require admin authentication")
 try:
  urllib.request.urlopen("http://127.0.0.1:3000/admin/card-metadata-review",timeout=5)
 except HTTPError as e:
  if e.code not in (401,403):fail("Metadata review route authentication failed")
 else:fail("Metadata review route must require admin authentication")
 try:
  urllib.request.urlopen("http://127.0.0.1:3000/admin/standard-card-pilot/activation",timeout=5)
 except HTTPError as e:
  if e.code not in (401,403):fail("Pilot activation route authentication failed")
 else:fail("Pilot activation route must require admin authentication")
 with urllib.request.urlopen("http://127.0.0.1:3000/standard-card-logo.png",timeout=5) as r:
  b=r.read()
  if r.status!=200 or hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()!=LOGO:fail("Public standard logo not verified")
def stage_files(stage,ref):
 for name,h in PAYLOAD.items():
  p=stage/name
  with urllib.request.urlopen(REPO+ref+"/"+name,timeout=60) as r:p.write_bytes(r.read())
  if blob(p)!=h:fail("Payload hash mismatch: "+name)
 html=(stage/"admin.html").read_text()
 for i,script in enumerate(re.findall(r"<script\b[^>]*>(.*?)</script>",html,re.S|re.I)):
  if script.strip():
   part=stage/("admin-script-"+str(i)+".js");part.write_text(script);run(["node","--check",str(part)],cwd=stage)
 for name in ("server.js","app.js","world-cuisines.js"):
  run(["node","--check",str(stage/name)],cwd=stage)
 run(["node","--test",str(stage/"standard-recipe-card.test.mjs"),str(stage/"card-step-numbering.test.mjs"),str(stage/"standard-card-pilot-review.test.mjs"),str(stage/"card-row-alignment.test.mjs"),str(stage/"card-photo-height.test.mjs"),str(stage/"card-nunito.test.mjs"),str(stage/"card-info-favorites.test.mjs"),str(stage/"standard-card-metadata.test.mjs"),str(stage/"card-metadata-review.test.mjs"),str(stage/"standard-card-pilot-activation.test.mjs")],cwd=stage)

def scan_pilot(stage):
 info=process()
 storage=info.get("NILI_STORAGE_ROOT") or info.get("env",{}).get("NILI_STORAGE_ROOT") or ""
 code="import \"dotenv/config\";\nimport fs from \"node:fs\";\nimport path from \"node:path\";\nimport {pathToFileURL} from \"node:url\";\nconst stage=process.argv[1], STORAGE_ROOT=path.resolve(process.argv[2]||process.env.NILI_STORAGE_ROOT||process.cwd()),__dirname=process.cwd();\nfunction normalizeDiscoveryMediaUrl(value){\n  let url=String(value || \"\").trim().replace(/\\\\/g,\"/\");\n  if(!url || /\\/flags\\//i.test(url)) return \"\";\n\n  url=url\n    .replace(/\\/recipe-import-images\\/optimized-images\\//gi,\"/optimized-images/\")\n    .replace(/\\/recipe-import-images\\/recipe-import-images\\//gi,\"/recipe-import-images/\");\n\n  if(!/^https?:\\/\\//i.test(url) && !url.startsWith(\"/\")){\n    url=`/${url}`;\n  }\n  return url;\n}\nfunction localRecipeMediaExists(url){\n  if(/^https?:\\/\\//i.test(url)) return true;\n\n  const clean=String(url || \"\")\n    .split(/[?#]/)[0]\n    .replace(/^\\/+/,\"\");\n  if(!clean) return false;\n\n  try{\n    return fs.existsSync(path.join(__dirname,decodeURIComponent(clean)));\n  }catch{\n    return false;\n  }\n}\nfunction localDiscoveryMediaPath(value){\n  const url=normalizeDiscoveryMediaUrl(value);\n  if(!url || /^https?:\\/\\//i.test(url)) return \"\";\n\n  const clean=url.split(/[?#]/)[0].replace(/^\\/+/,\"\");\n  if(!/^(creator-uploads|recipe-import-images|optimized-images)\\//i.test(clean)){\n    return \"\";\n  }\n\n  try{\n    const decoded=decodeURIComponent(clean);\n    const storageCandidate=path.resolve(STORAGE_ROOT,decoded);\n    const storagePrefix=`${STORAGE_ROOT}${path.sep}`.toLowerCase();\n    if(\n      storageCandidate.toLowerCase().startsWith(storagePrefix) &&\n      fs.existsSync(storageCandidate)\n    ){\n      return storageCandidate;\n    }\n\n    const appCandidate=path.resolve(__dirname,decoded);\n    const appPrefix=`${__dirname}${path.sep}`.toLowerCase();\n    if(\n      appCandidate.toLowerCase().startsWith(appPrefix) &&\n      fs.existsSync(appCandidate)\n    ){\n      return appCandidate;\n    }\n  }catch{\n    return \"\";\n  }\n\n  return \"\";\n}\nfunction discoveryMediaUrls(recipe){\n  const values=[\n    recipe?.mediaUrl,\n    recipe?.fullImage,\n    recipe?.image,\n    ...(Array.isArray(recipe?.mediaUrls) ? recipe.mediaUrls : [])\n  ];\n  if(recipe?.mediaFile) values.push(`/creator-uploads/${recipe.mediaFile}`);\n\n  const candidates=values\n    .map(normalizeDiscoveryMediaUrl)\n    .filter(Boolean)\n    .flatMap(url => url.toLowerCase().endsWith(\".webp\")\n      ? [url,url.slice(0,-5)]\n      : [url]\n    );\n\n  return [...new Set(candidates)].filter(localRecipeMediaExists);\n}\nconst {mountStandardCardPilotReview}=await import(pathToFileURL(path.join(stage,\"standard-card-pilot-review.mjs\")));\nconst {translationIssues}=await import(pathToFileURL(path.join(stage,\"card-localization-validation.mjs\")));\nconst recipes=JSON.parse(fs.readFileSync(path.join(STORAGE_ROOT,\"approved-recipes/approved_recipes.json\"),\"utf8\"));\nlet handler;\nconst app={get(p,...f){if(p===\"/admin/standard-card-pilot/activation\")handler=f.at(-1)},post(){}};\nmountStandardCardPilotReview(app,{requireAdmin(){},dir:\"/root/nili-card-pilot-AXh8ld\",readRecipes:()=>recipes,writeRecipes(){throw Error(\"Read-only precheck\")},mapRecipe:r=>r,resolvePhoto:r=>discoveryMediaUrls(r)[0]||\"\",resolveFlag:()=>({}),assetBase:\"https://api.niliskitchen.com\",validate:translationIssues});\nconst res={set(){return this},status(n){this.code=n;return this},json(data){console.log(JSON.stringify({ready:data.ready,active:data.active,errors:data.errors,error:data.error}));if(!data.success||data.ready!==100)process.exitCode=1;return this}};\nhandler({},res);\n"
 p=subprocess.run(["node","--input-type=module","-e",code,str(stage),storage],cwd=APP,timeout=90,capture_output=True,text=True)
 if p.stdout.strip():print("PILOT READ-ONLY:",p.stdout.strip(),flush=True)
 if p.returncode:fail("Pilot validation failed — no activation or live change")

def main():
 arg=argparse.ArgumentParser()
 arg.add_argument("--ref",required=True);arg.add_argument("--apply",action="store_true")
 args=arg.parse_args()
 if os.geteuid()!=0:fail("Root required")
 if not re.fullmatch(r"[a-f0-9]{40}",args.ref):fail("Immutable commit required")
 live=inspect(quiet_jobs=not args.apply)
 print("LIVE BASE / HEALTH / BRAND: OK",flush=True)
 with tempfile.TemporaryDirectory(prefix="nili-standard-stage-") as td:
  stage=Path(td);stage_files(stage,args.ref)
  print("PAYLOAD HASH / 39 TESTS: OK",flush=True)
  scan_catalogue(stage)
  if not args.apply:
   print("PRECHECK OK — no live changes");return
  if inspect()!=live:fail("Live version changed during precheck")
  if all(live[name]==PAYLOAD[name] for name in BASE):
   verify_card_route();print("BACKEND ALREADY INSTALLED — NO RESTART");return
  backup=Path("/root")/("nili-card-pilot-activate-backup-"+datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f"));backup.mkdir(mode=0o700)
  old={}
  for name in BASE:
   p=APP/name
   if p.exists():
    shutil.copy2(p,backup/name);old[name]=(p.read_bytes(),p.stat())
   else:old[name]=None
  if inspect()!=live:fail("Live version changed before installation")
  written=[]
  try:
   for name in ("standard-recipe-card.mjs","standard-card-pilot-review.mjs","server.js"):
    previous=old[name];atomic(APP/name,(stage/name).read_bytes(),previous[1] if previous else None);written.append(name)
   run(["pm2","restart",NAME]);wait_health();verify_card_route()
  except BaseException:
   for name in reversed(written):
    previous=old[name];p=APP/name
    if previous:atomic(p,*previous)
    else:p.unlink(missing_ok=True)
   run(["pm2","restart",NAME]);wait_health();print("ROLLBACK OK",flush=True);raise
  print("BACKEND APPLY OK — API HTTP 200 — PILOT AUTH / STANDARD ROUTE / LOGO OK")
  print("BACKUP:",backup)
  print("No recipe, legacy card, translation, or paid production was modified. Upload reviewed admin.html separately to Bluehost. No other frontend files changed.")
if __name__=="__main__":
 try:
  with open("/root/.nili-veo-install.lock","a") as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);main()
 except Exception as err:raise SystemExit("STOP: "+str(err))
