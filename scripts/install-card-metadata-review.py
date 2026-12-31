#!/usr/bin/env python3
"""Install the extended standard-card information and source update with guarded rollback."""
import argparse, datetime, fcntl, hashlib, json, os, re, shutil, stat, subprocess, tempfile, time, urllib.request
from pathlib import Path
APP=Path("/opt/projects/niliskitchen").resolve()
NAME="niliskitchen-api"
REPO="https://raw.githubusercontent.com/Didi1967/Nili-s-Kitchen/"
BASE={"server.js":"5ac5a2c010e27efd64d4f810bc66d824b79e6641","standard-card-metadata.mjs":"c21502182ce9db40d63f3769af3f188716560782","card-metadata-review.mjs":None}
PAYLOAD={"card-info-favorites.test.mjs":"22faf32a4b05991df50bba3e4862d14c00887b5c","card-localization-validation.mjs":"a998018ed5d6f0aff7ccda66387adbba0d853bda","card-metadata-review.mjs":"2716c3430d8bae61202080f9b4f702775de2b9ae","card-metadata-review.test.mjs":"35308292c043a0f432558c7fe529be9bb03646db","card-nunito.test.mjs":"fbe457a47d140a51adc98eca1d3777ffbe77c5a8","card-photo-height.test.mjs":"69bfb0a2fe891eb9716e552890639ba2ae6b6c80","card-row-alignment.test.mjs":"386304bce060046fce1fe06927501d0a61075956","card-step-numbering.test.mjs":"cb89506adb41786b30f256d404a496851b468701","standard-card-metadata.mjs":"2018ab1fa7df8e05222d7e19b8bdb3782c0566a3","standard-card-metadata.test.mjs":"85bfdc5e5fdbf5d69c6b2fdeb23ccbec2f72c4e2","standard-card-pilot-review.mjs":"36d1ebbc26037bc2aa1ff1580d7db275248cbcc2","standard-card-pilot-review.test.mjs":"5448896ac25bb6796cd31df26b09c1f3711cd8a7","standard-recipe-card.mjs":"cec355f82f079cd00507ccb5f193c58ed47ab937","standard-recipe-card.test.mjs":"93a3b4ca6f82cf6ad9b61bb28c243b23642c4a73","app.js":"b70edf7fa39429ca98230120d2f0b46427a38e63","server.js":"6055f1ebcd51059588f508536e3811c3fa51b50a","world-cuisines.js":"f11d714d1433848e9e7d2acdb90e2128bf4f4be7","admin.html":"d843a1077c197912aed3d8d3780db67e6dc6c2e8"}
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
 for name in ("card-localization-validation.mjs","standard-card-pilot-review.mjs","standard-recipe-card.mjs"):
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
 run(["node","--test",str(stage/"standard-recipe-card.test.mjs"),str(stage/"card-step-numbering.test.mjs"),str(stage/"standard-card-pilot-review.test.mjs"),str(stage/"card-row-alignment.test.mjs"),str(stage/"card-photo-height.test.mjs"),str(stage/"card-nunito.test.mjs"),str(stage/"card-info-favorites.test.mjs"),str(stage/"standard-card-metadata.test.mjs"),str(stage/"card-metadata-review.test.mjs")],cwd=stage)

def scan_catalogue(stage):
 info=process()
 storage=info.get("NILI_STORAGE_ROOT") or info.get("env",{}).get("NILI_STORAGE_ROOT") or ""
 code="import \"dotenv/config\";\nimport fs from \"node:fs\";\nimport path from \"node:path\";\nimport {pathToFileURL} from \"node:url\";\nimport * as all from \"xlsx\";\nconst stage=process.argv[1], root=path.resolve(process.argv[2]||process.env.NILI_STORAGE_ROOT||process.cwd());\nconst xlsx=all.default||all;\nconst {masterIndex}=await import(pathToFileURL(path.join(stage,\"standard-card-metadata.mjs\")));\nconst {scanReview}=await import(pathToFileURL(path.join(stage,\"card-metadata-review.mjs\")));\nfunction exportIngredientText(value) {\n  if (!Array.isArray(value)) {\n    return String(value || \"\").replace(/\\r\\n?/g, \"\\n\");\n  }\n\n  return value\n    .map(item => {\n      if (typeof item === \"string\") return item;\n      return item?.original || item?.originalString || item?.text || item?.name || \"\";\n    })\n    .filter(Boolean)\n    .join(\"\\n\")\n    .replace(/\\r\\n?/g, \"\\n\");\n}\n\nfunction exportInstructionText(recipe) {\n  if (typeof recipe?.instructions === \"string\" && recipe.instructions.trim()) {\n    return recipe.instructions.replace(/\\r\\n?/g, \"\\n\");\n  }\n\n  if (Array.isArray(recipe?.instructions)) {\n    return exportIngredientText(recipe.instructions);\n  }\n\n  const groups = Array.isArray(recipe?.analyzedInstructions)\n    ? recipe.analyzedInstructions\n    : [];\n\n  return groups\n    .flatMap(group => Array.isArray(group?.steps) ? group.steps : [])\n    .map((step, index) => `${step?.number || index + 1}. ${step?.step || \"\"}`.trim())\n    .join(\"\\n\");\n}\n\n\nfunction safeRecipeSourceUrl(value){\n  try{\n    const u=new URL(String(value||\"\").trim());\n    if(![\"http:\",\"https:\"].includes(u.protocol)||u.username||u.password)return \"\";\n    for(const key of [...u.searchParams.keys()]){\n      if(/^(?:api[_-]?key|app[_-]?(?:key|id)|access[_-]?token|token|secret|password|authorization)$/i.test(key))u.searchParams.delete(key);\n    }\n    return u.href;\n  }catch{return \"\";}\n}\n\nconst source=recipe=>({name:recipe.adminTitleTr||recipe.title||\"\",ingredients:String(recipe.adminIngredientsTr||exportIngredientText(recipe.ingredients)||\"\"),steps:String(recipe.adminInstructionsTr||exportInstructionText(recipe)||\"\")});\nconst recipes=JSON.parse(fs.readFileSync(path.join(root,\"approved-recipes/approved_recipes.json\"),\"utf8\"));\nconst book=xlsx.readFile(path.join(root,\"excel-master/nilis-kitchen-professional-master.xlsx\"),{sheets:[\"Sisteme Aktarım\",\"Tarifler\",\"Ek İçerikler\",\"Kalite Kontrol\"],cellDates:false});\nconst result=scanReview(recipes,masterIndex(xlsx,book),source,safeRecipeSourceUrl);\nconsole.log(JSON.stringify({counts:result.counts,NK000001:result.candidates.find(r=>r.id===\"NK-000001\")?Object.keys(result.candidates.find(r=>r.id===\"NK-000001\").available):\"not eligible\",standardLanguages:Object.keys(recipes.find(r=>r.importRecipeId===\"NK-000001\")?.standardCardLanguages||{})}));\n"
 report=json.loads(run(["node","--input-type=module","-e",code,str(stage),storage],timeout=90))
 print("CATALOGUE READ-ONLY:",json.dumps(report,ensure_ascii=False),flush=True)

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
  print("PAYLOAD HASH / 36 TESTS: OK",flush=True)
  scan_catalogue(stage)
  if not args.apply:
   print("PRECHECK OK — no live changes");return
  if inspect()!=live:fail("Live version changed during precheck")
  if all(live[name]==PAYLOAD[name] for name in BASE):
   verify_card_route();print("BACKEND ALREADY INSTALLED — NO RESTART");return
  backup=Path("/root")/("nili-card-metadata-review-backup-"+datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f"));backup.mkdir(mode=0o700)
  old={}
  for name in BASE:
   p=APP/name
   if p.exists():
    shutil.copy2(p,backup/name);old[name]=(p.read_bytes(),p.stat())
   else:old[name]=None
  if inspect()!=live:fail("Live version changed before installation")
  written=[]
  try:
   for name in ("standard-card-metadata.mjs","card-metadata-review.mjs","server.js"):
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
