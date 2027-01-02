#!/usr/bin/env python3
"""Install search and Admin premium-card pilot on the verified #55 release."""
import argparse, datetime, fcntl, hashlib, json, os, re, shutil, stat, subprocess, tempfile, time, urllib.request
from pathlib import Path
APP=Path("/opt/projects/niliskitchen").resolve()
NAME="niliskitchen-api"
REPO="https://raw.githubusercontent.com/Didi1967/Nili-s-Kitchen/"
BASE={'server.js': 'd0bb2cf8fd984c578d130d1dfabd76fafe25b492', 'ebook-selection.mjs': None, 'premium-card.html': None, 'premium-card.js': None, 'premium-card-page.js': None, 'premium-card.css': None}
PAYLOAD={'card-info-favorites.test.mjs': 'ff22f642947e050cedeb3f9f904b94524b002085', 'card-localization-validation.mjs': '855042dee0b114e2a5beba94041a5bf56176c7cb', 'card-metadata-review.mjs': '2716c3430d8bae61202080f9b4f702775de2b9ae', 'card-metadata-review.test.mjs': '35308292c043a0f432558c7fe529be9bb03646db', 'card-nunito.test.mjs': 'fbe457a47d140a51adc98eca1d3777ffbe77c5a8', 'card-photo-height.test.mjs': '69bfb0a2fe891eb9716e552890639ba2ae6b6c80', 'card-row-alignment.test.mjs': '092ee639396cefb828d4d6da89dd6815ea28eb84', 'card-step-numbering.test.mjs': 'cb89506adb41786b30f256d404a496851b468701', 'standard-card-generation.mjs': '86b268f7a82035e0270921c3aae6cf949daff3e6', 'standard-card-generation.test.mjs': '31adb0466cea51a19a613434ed2fce94b0886abc', 'standard-card-metadata.mjs': '2018ab1fa7df8e05222d7e19b8bdb3782c0566a3', 'standard-card-metadata.test.mjs': '85bfdc5e5fdbf5d69c6b2fdeb23ccbec2f72c4e2', 'standard-card-pilot-activation.test.mjs': 'e04dd66b862bc924b741baaa8c71f0dafd3b6f67', 'standard-card-pilot-review.mjs': 'd1ae48b3817490ba6494c4f9e7a990b9d0eda771', 'standard-card-pilot-review.test.mjs': '5448896ac25bb6796cd31df26b09c1f3711cd8a7', 'standard-recipe-card.mjs': '5c9411d09e417a47e5b85a4c0edbb57c37bcde7f', 'standard-recipe-card.test.mjs': 'd5f0494f04cec8b66bcd7187851debc101fcc7c4', 'app.js': 'b9eb29cbce011b70ca2bf5b697ff539d864d79d0', 'server.js': '31af4bac89bbbad52d8ea3ce12152fabbeabf04d', 'world-cuisines.js': 'ff15c8dde1cb0a4e7809feb5c4bbfe1a6fb9a090', 'admin.html': '0ed62c7d93d4c7276da65eaeb0d304d3f51ed0ab', 'public-language.test.mjs': '4a5fb6684a87efe8569d416543c374089f85a611', 'index.html': '255e1331268873cc7964e158af015e6f21955f11', 'world-cuisines.html': '26672b51718ece74d8a582b4ad2bfddd9d1f7f41', 'nili-archive.js': 'aa90b7d3e7a0772641112cb16b172acbe71d5b41', 'nili-archive.html': '056d3cef787d9e3e16a8e95cb192264fe8c48316', 'meal-plan.js': 'b30f3a143b6893f3dbb4279ee3eb532ac68f6b4c', 'meal-plan.html': '0f928cbc62191aa7298f129399ec0937c74a3ff3', 'country-label-consistency.test.mjs': 'a07c7363d34300535ab8e547dbe346de432b7423', 'card-retirement.test.mjs': '25020db2747305acd544f28e44fd3a1dfcd00cce', 'card-qa-recheck.mjs': 'c87cbdc9fa0727b727ad53b470efecc2a9a5fbcd', 'ebook-selection.mjs': '8a4959ebcfd4e0a12682718031f6eca6ff87a883', 'ebook-builder.js': '589a4e6216f5a19bcfb405e67ab21a5f4a0a7e9c', 'ebook-builder.html': '6c3c878ee9dc36460c0d310b0a14f7a9584055ad', 'premium-card-page.js': 'b3df69273886089fd322f9501c9760712bcbe090', 'ebook-builder.css': '132daafce758c2c31af84a07d5ef4d216a1cd08f', 'test-ebook-selection.mjs': 'b1e9d5fa7b7cf3bed88af0a402c5de8d10e0118d', 'test-premium-card.mjs': '4535ad3090a105563717a5f3c3cfd6bd1e5dd011', 'premium-card.html': '1c98d48ff14e0dc2822c34f24ca93687e21018f6', 'premium-card.css': '502353a6ab6e4697135c228aad4e078cc8936840', 'premium-card.js': '7d0b1ac1ab4582f5463884014b82f3c50ff4d8aa'}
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
 for name in ("standard-card-generation.mjs","standard-recipe-card.mjs","standard-card-metadata.mjs","card-metadata-review.mjs","standard-card-pilot-review.mjs","card-localization-validation.mjs"):
  if live_hash(name)!=PAYLOAD[name]:fail("Prerequisite mismatch: "+name)
 live={name:live_hash(name) for name in BASE}
 target={name:PAYLOAD[name] for name in BASE}
 for name,hash_value in live.items():
  if hash_value not in (BASE[name],target[name]):fail("Live version mismatch: "+name+" "+str(hash_value))
 if live!=BASE and live!=target:fail("Mixed backend versions; inspect before proceeding")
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
  standard=private/"standard-card-generation.json"
  if standard.exists() and json.loads(standard.read_text()).get("status")=="running":fail("Standard card generation active; wait before deployment")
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
 from urllib.error import HTTPError
 try:
  urllib.request.urlopen("http://127.0.0.1:3000/admin/standard-generation/qa",timeout=5)
 except HTTPError as e:
  if e.code not in (401,403):fail("QA route authentication check failed")
 else:fail("QA route authentication missing")
 # Unknown record must not invoke a translation or reveal any recipe data.
 from urllib.error import HTTPError
 try:
  urllib.request.urlopen("http://127.0.0.1:3000/recipe-posters/__retired_probe__.webp",timeout=5)
 except HTTPError as e:
  if e.code!=410:fail("Legacy poster route not retired")
 else:fail("Legacy poster route still active")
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
 try:
  urllib.request.urlopen("http://127.0.0.1:3000/admin/standard-generation/status",timeout=5)
 except HTTPError as e:
  if e.code not in (401,403):fail("Standard generation route authentication failed")
 else:fail("Standard generation route must require admin authentication")
 with urllib.request.urlopen("http://127.0.0.1:3000/standard-card-logo.png",timeout=5) as r:
  b=r.read()
  if r.status!=200 or hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()!=LOGO:fail("Public standard logo not verified")
def stage_files(stage,ref):
 for name,h in PAYLOAD.items():
  p=stage/name
  for attempt in range(3):
   try:
    with urllib.request.urlopen(REPO+ref+"/"+name,timeout=60) as r:p.write_bytes(r.read())
    if blob(p)!=h:fail("Payload hash mismatch: "+name)
    break
   except Exception:
    if attempt==2:raise
    time.sleep(attempt+1)
 html=(stage/"admin.html").read_text()
 for i,script in enumerate(re.findall(r"<script\b[^>]*>(.*?)</script>",html,re.S|re.I)):
  if script.strip():
   part=stage/("admin-script-"+str(i)+".js");part.write_text(script);run(["node","--check",str(part)],cwd=stage)
 for name in ("server.js","app.js","world-cuisines.js","nili-archive.js","meal-plan.js","ebook-builder.js","ebook-selection.mjs","premium-card-page.js","premium-card.js"):
  run(["node","--check",str(stage/name)],cwd=stage)
 run(["node","--test",str(stage/"standard-recipe-card.test.mjs"),str(stage/"card-step-numbering.test.mjs"),str(stage/"standard-card-pilot-review.test.mjs"),str(stage/"card-row-alignment.test.mjs"),str(stage/"card-photo-height.test.mjs"),str(stage/"card-nunito.test.mjs"),str(stage/"card-info-favorites.test.mjs"),str(stage/"standard-card-metadata.test.mjs"),str(stage/"card-metadata-review.test.mjs"),str(stage/"standard-card-pilot-activation.test.mjs"),str(stage/"standard-card-generation.test.mjs"),str(stage/"public-language.test.mjs"),str(stage/"country-label-consistency.test.mjs"),str(stage/"card-retirement.test.mjs"),str(stage/"test-ebook-selection.mjs"),str(stage/"test-premium-card.mjs")],cwd=stage)

def check_active_pilot():
 info=process()
 storage=info.get("NILI_STORAGE_ROOT") or info.get("env",{}).get("NILI_STORAGE_ROOT")
 code='import "dotenv/config";import fs from "node:fs";import path from "node:path";const root=path.resolve(process.argv[1]||process.env.NILI_STORAGE_ROOT||process.cwd());const records=JSON.parse(fs.readFileSync(path.join(root,"approved-recipes/approved_recipes.json"),"utf8"));const count=records.flatMap(r=>Object.values(r.standardCardLanguages||{})).filter(c=>c.version==="standard-dynamic-v1"&&c.translationSource==="pilot").length;console.log(JSON.stringify({pilotActive:count,apiKeyConfigured:Boolean(process.env.OPENAI_API_KEY)}));'
 report=json.loads(run(["node","--input-type=module","-e",code,storage or ""],timeout=30))
 print("PILOT PRESERVED:",json.dumps(report),flush=True)
 if report.get("pilotActive",0)<100:fail("Expected 100 activated pilot cards")
 if not report.get("apiKeyConfigured"):fail("Recipe translation key unavailable")

def audit_candidates(stage):
 info=process()
 storage=info.get("NILI_STORAGE_ROOT") or info.get("env",{}).get("NILI_STORAGE_ROOT")
 code='import "dotenv/config";import path from "node:path";import {pathToFileURL} from "node:url";const root=path.resolve(process.argv[1]||process.env.NILI_STORAGE_ROOT||process.cwd());const {auditStorage}=await import(pathToFileURL(process.argv[2]).href);console.log(JSON.stringify(auditStorage(root)));'
 report=json.loads(run(["node","--input-type=module","-e",code,storage or "",str(stage/"card-qa-recheck.mjs")],timeout=60))
 remaining=report.pop("remaining")
 print("QA RECHECK (READ ONLY, NO API):",json.dumps(report,ensure_ascii=False),flush=True)
 for row in remaining[:35]:
  print("STILL REJECTED:",json.dumps(row,ensure_ascii=False),flush=True)
 if len(remaining)>35:print("MORE REJECTED:",len(remaining)-35,flush=True)

def verify_search_routes():
 from urllib.error import HTTPError
 def post(route,body):
  request=urllib.request.Request("http://127.0.0.1:3000"+route,data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
  with urllib.request.urlopen(request,timeout=15) as r:return json.load(r)
 result=post("/ebook-selection",{"size":50,"lang":"tr","countOnly":True})
 if not isinstance(result.get("availableCount"),int) or result["availableCount"]<1:fail("Catalogue count failed")
 result=post("/ebook-selection/search",{"query":"","lang":"tr","limit":2,"offset":0})
 if not result.get("recipes") or not result["recipes"][0].get("id"):fail("Catalogue search failed")
 for route in ("/admin/premium-card/ebook-selection/search","/admin/premium-card/ebook-selection/detail"):
  try:post(route,{"lang":"tr","query":"","id":"missing"})
  except HTTPError as e:
   if e.code!=401:fail("Unexpected premium authentication response")
  else:fail("Unauthenticated premium route exposed")
 for name in ("premium-card.html","premium-card.js","premium-card-page.js","premium-card.css"):
  with urllib.request.urlopen("http://127.0.0.1:3000/"+name,timeout=5) as r:
   b=r.read()
   if hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()!=PAYLOAD[name]:fail("Premium asset hash mismatch: "+name)
 print("SEARCH / PREMIUM ADMIN AUTH / ASSETS: OK",flush=True)

def main():
 arg=argparse.ArgumentParser()
 arg.add_argument("--ref",required=True);arg.add_argument("--apply",action="store_true")
 args=arg.parse_args()
 if os.geteuid()!=0:fail("Root required")
 if not re.fullmatch(r"[a-f0-9]{40}",args.ref):fail("Immutable commit required")
 live=inspect()
 verify_card_route()
 print("LIVE BASE / HEALTH / BRAND / IDLE JOBS: OK",flush=True)
 with tempfile.TemporaryDirectory(prefix="nili-standard-stage-") as td:
  stage=Path(td);stage_files(stage,args.ref)
  print("PAYLOAD HASH / 105 TESTS: OK",flush=True)
  check_active_pilot()
  if not args.apply:
   print("PRECHECK OK — no live changes");return
  if inspect()!=live:fail("Live version changed during precheck")
  if all(live[name]==PAYLOAD[name] for name in BASE):
   verify_card_route();verify_search_routes();print("BACKEND ALREADY INSTALLED — NO RESTART");return
  backup=Path("/root")/("nili-search-premium-backup-"+datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f"));backup.mkdir(mode=0o700)
  old={}
  for name in BASE:
   p=APP/name
   if p.exists():
    shutil.copy2(p,backup/name);old[name]=(p.read_bytes(),p.stat())
    if blob(backup/name)!=live[name]:fail("Backup verification failed: "+name)
   else:old[name]=None
  if inspect()!=live:fail("Live version changed before installation")
  written=[]
  try:
   for name in BASE:
    previous=old[name];atomic(APP/name,(stage/name).read_bytes(),previous[1] if previous else None);written.append(name)
   run(["pm2","restart",NAME]);wait_health();verify_card_route();verify_search_routes();check_active_pilot()
   if any(live_hash(name)!=PAYLOAD[name] for name in BASE):fail("Installed hash mismatch")
  except BaseException:
   for name in reversed(written):
    previous=old[name];p=APP/name
    if previous:atomic(p,*previous)
    else:p.unlink(missing_ok=True)
   run(["pm2","restart",NAME]);wait_health();print("ROLLBACK OK",flush=True);raise
  print("BACKEND APPLY OK — API HTTP 200 — PILOT AUTH / STANDARD ROUTE / LOGO OK")
  print("BACKUP:",backup)
  print("Search and Admin premium-card backend installed. No saved recipes, cards or billing modified. Deploy reviewed frontend files to Bluehost separately.")
if __name__=="__main__":
 try:
  with open("/root/.nili-veo-install.lock","a") as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);main()
 except Exception as err:raise SystemExit("STOP: "+str(err))
