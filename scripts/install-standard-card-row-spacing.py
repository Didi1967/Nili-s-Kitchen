#!/usr/bin/env python3
"""Install only the standard-card layout module, without changing recipe records."""
import argparse, datetime, fcntl, hashlib, json, os, re, shutil, stat, subprocess, tempfile, time, urllib.request
from pathlib import Path
APP=Path("/opt/projects/niliskitchen").resolve()
NAME="niliskitchen-api"
REPO="https://raw.githubusercontent.com/Didi1967/Nili-s-Kitchen/"
BASE={"server.js":"ced8cc7aea8915f28bed2f777dc884a77d870ad6","standard-recipe-card.mjs":"7db22cc8fcb8cc8bd3077a7c191281fb1be49cfd"}
PAYLOAD={"server.js":"ced8cc7aea8915f28bed2f777dc884a77d870ad6","standard-recipe-card.mjs":"f7844875976cfd25d143eb3f48aab4bc00126269","standard-recipe-card.test.mjs":"9b11365d1d3b2a04ab622da83e8903891f69edb2","modern-recipe-card-layout.mjs":"20054fae1ba041d241afe3aa08a27ff054aa71d5","modern-recipe-card-layout.test.mjs":"06f87b5c7c45f8b9e557c8b32a90f759137c49d6"}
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
 live={name:live_hash(name) for name in BASE}
 target={name:PAYLOAD[name] for name in BASE}
 if live not in (BASE,target):
  for name,hash_value in live.items():
   if hash_value not in (BASE[name],target[name]):fail("Live version mismatch: "+name+" "+str(hash_value))
  fail("Mixed live versions; inspect before apply")
 logo=APP/"logo-transparent.png"
 if not regular(logo) or blob(logo)!=LOGO:fail("Brand logo mismatch")
 if not quiet_jobs:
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
 with urllib.request.urlopen("http://127.0.0.1:3000/standard-card-logo.png",timeout=5) as r:
  b=r.read()
  if r.status!=200 or hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()!=LOGO:fail("Public standard logo not verified")
def stage_files(stage,ref):
 for name,h in PAYLOAD.items():
  p=stage/name
  with urllib.request.urlopen(REPO+ref+"/"+name,timeout=60) as r:p.write_bytes(r.read())
  if blob(p)!=h:fail("Payload hash mismatch: "+name)
 run(["node","--check",str(stage/"server.js")],cwd=stage)
 run(["node","--test",str(stage/"standard-recipe-card.test.mjs"),str(stage/"modern-recipe-card-layout.test.mjs")],cwd=stage)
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
  print("PAYLOAD HASH / CARD TESTS: OK",flush=True)
  if not args.apply:
   print("PRECHECK OK — no live changes");return
  if inspect()!=live:fail("Live version changed during precheck")
  if all(live[name]==PAYLOAD[name] for name in BASE):
   verify_card_route();print("BACKEND ALREADY INSTALLED — NO RESTART");return
  backup=Path("/root")/("nili-standard-spacing-backup-"+datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f"));backup.mkdir(mode=0o700)
  old={}
  for name in BASE:
   p=APP/name
   if p.exists():
    shutil.copy2(p,backup/name);old[name]=(p.read_bytes(),p.stat())
   else:old[name]=None
  if inspect()!=live:fail("Live version changed before installation")
  written=[]
  try:
   for name in ("standard-recipe-card.mjs",):
    previous=old[name];atomic(APP/name,(stage/name).read_bytes(),previous[1] if previous else None);written.append(name)
   run(["pm2","restart",NAME]);wait_health();verify_card_route()
  except BaseException:
   for name in reversed(written):
    previous=old[name];p=APP/name
    if previous:atomic(p,*previous)
    else:p.unlink(missing_ok=True)
   run(["pm2","restart",NAME]);wait_health();print("ROLLBACK OK",flush=True);raise
  print("BACKEND APPLY OK — API HTTP 200 — STANDARD ROUTE / LOGO OK")
  print("BACKUP:",backup)
  print("LAYOUT ONLY: no recipe, legacy card, translation, paid video production, or frontend file modified.")
if __name__=="__main__":
 try:
  with open("/root/.nili-veo-install.lock","a") as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);main()
 except Exception as err:raise SystemExit("STOP: "+str(err))
