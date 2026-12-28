#!/usr/bin/env python3
"""Nili original MP4 duration limit removal: guarded installation."""
import argparse
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import time
import urllib.request

APP=Path("/opt/projects/niliskitchen").resolve()
REPO="https://raw.githubusercontent.com/Didi1967/Nili-s-Kitchen/"
NAME="niliskitchen-api"
BASE={
  "ai/production-studio.mjs": "a94a6f871891b9e07b8d6400e2e3d161ac4f3c10",
  "ai/production-routes.mjs": "a5c9de963f6f1ba4128b5819b5818d1018883d8d",
  "ai/video-master-prompt.mjs": "89c36dcdeb6b09a886b591368c3e2cf4b5280cd3",
  "ai/production-chat-package.mjs": "79a3baf8a0db77a3a03e1f415a15b142f99997a8",
  "ai/production-editor.mjs": "5f4a821a4f70b69628b88f76bb64a5a1dc9875b5"
}
CURRENT={"ai/production-studio.mjs":"43b4ecddd8800eba415774019d8854e43e65d01d","ai/production-routes.mjs":"403ebb54bce83b105f56785c19ec443a1eb14999","ai/video-master-prompt.mjs":"627344c6c63caddfec3c22a3e94db5d40fa5172e","ai/production-chat-package.mjs":"5458c45751c8b5bf9fbc10e6faef2961988dd606","ai/production-editor.mjs":"8867065cbb7716032f01de42da3cf3cd505a740f"}
PUBLISHED={
  "ai/production-studio.mjs": "9ba96fd034eda94f6128d514794b6315fa50a8a8",
  "ai/production-routes.mjs": "403ebb54bce83b105f56785c19ec443a1eb14999",
  "ai/video-master-prompt.mjs": "627344c6c63caddfec3c22a3e94db5d40fa5172e",
  "ai/production-chat-package.mjs": "5458c45751c8b5bf9fbc10e6faef2961988dd606",
  "ai/production-editor.mjs": "8867065cbb7716032f01de42da3cf3cd505a740f"
}
REELS={
  "ai/production-studio.mjs":"9f458cc63f8af8d3c57ec9636175b2560adc1a56",
  "ai/production-routes.mjs":"81c44adfb2d942066153221e10a35ada91130995",
  "ai/video-master-prompt.mjs":"9e572c5542778fdd5b1326758bef91723ab8682a",
  "ai/production-chat-package.mjs":"e04e531bbcbfbf66e05b3fecf9d5238c2afae3ee",
  "ai/production-editor.mjs":"8d0f1cf930e6a6fd1f133d1fc491bafdeaf4eec9",
  "ai/production-video-media.mjs":"7f9b6ea348e534ac293c69ff2406594de4b2d46c"
}
for known in (BASE,CURRENT,PUBLISHED):known["ai/production-video-media.mjs"]="7f9b6ea348e534ac293c69ff2406594de4b2d46c"
PAYLOAD={
  "ai/production-video-media.mjs":"bd97741e537c112eb48c232c0f6549245cf17b19",
  "ai/production-video-media.test.mjs":"c8a7af664bbf2db45e2cc2c7b8522f264c91f85e",
  "ai/production-studio.mjs": "9f458cc63f8af8d3c57ec9636175b2560adc1a56",
  "ai/production-routes.mjs": "3768a6e827d06d9b6e647173bd6b9b85fbfd23c4",
  "ai/video-master-prompt.mjs": "9e572c5542778fdd5b1326758bef91723ab8682a",
  "ai/production-chat-package.mjs": "e04e531bbcbfbf66e05b3fecf9d5238c2afae3ee",
  "ai/production-editor.mjs": "8d0f1cf930e6a6fd1f133d1fc491bafdeaf4eec9",
  "admin.html": "a182b8672cf9a59177d3d638ee437c406fa424bb",
  "ai/production-integration.test.mjs": "62e3f37d387c30425465ca91e66dc51b620e05f8",
  "ai/video-master-prompt.test.mjs": "7bc52dcb458d0f743abf2a9cca17c90b5ab2e87e",
  "ai/production-studio.test.mjs": "e1a4f3e3db707a67387d350cb278e2d1eaa8dd72",
  "ai/production-bridge.test.mjs": "b31fe331058234ca52e7f53590d14f454bc16db3"
}
UNMODIFIED={
  "server.js": "3839b73dc71df84be6d69792b1930c56c9336c96",
  "ai/production-catalog.mjs": "afb938661f38c82a74c0292fa0a5eef8987cf68d",
  "ai/professional-recipe.mjs": "a6d777acb09905b505a6c339ddf1a5fd58468ac5",
  "ai/production-content.mjs": "d18dcf37ca70e5dda6a170a3b0767c6b603a3458",
  "ai/production-excel-sync.mjs": "de78ecdc08454bcf92ba1fe1d0bd31b2a1ee3d8e",
  "ai/production-integration.mjs": "45f29ad556e9df110d19e93db1fd3bbcb90e4529",
  "ai/public-recipe-video.mjs": "2c0e1445cdfbf714675125e61e67023506849349",
  "ai/veo-client.mjs": "af45a8db1bc2a51b953fd4dfbc348ed68c8c67d3",
  "ai/video-queue.mjs": "802dc8883b4db047ce9d3341bd62994b2e4b4594",
  "ai/production-bridge.mjs": "76da2440cfad8de4dfe7e39b98db015d0fcf0d8b"
}
LOGO="ai/assets/nili-video-logo.webp"
LOGO_SHA="27129df93d23e190a76bd7ba82ae5698d2681bba2afe77be5aac0bc738b8c574"
def fail(s): raise RuntimeError(s)
def regular(p):return p.is_file() and not p.is_symlink()
def blob(p):
 b=p.read_bytes();return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def run(args,cwd=APP,timeout=60):
 p=subprocess.run(args,cwd=cwd,timeout=timeout,capture_output=True,text=True)
 if p.returncode:fail(args[0]+" failed (exit "+str(p.returncode)+")")
 return p.stdout
def process():
 matches=[p for p in json.loads(run(["pm2","jlist"])) if p.get("name")==NAME]
 if len(matches)!=1:fail("PM2 process not unique")
 info=matches[0]["pm2_env"]
 if Path(info["pm_exec_path"]).resolve()!=APP/"server.js" or info.get("status")!="online":fail("Unexpected PM2 process or status")
 return info
def health():
 try:
  with urllib.request.urlopen("http://127.0.0.1:3000/health",timeout=3) as r:return r.status==200
 except Exception:return False
def wait_health():
 for _ in range(30):
  if health():
   process();return
  time.sleep(1)
 fail("API health did not recover")
def inspect():
 info=process()
 if not healthy_guard():fail("API health check failed")
 env=APP/".env"
 if not regular(env):fail("Missing regular .env")
 # Veo, Drive and every other .env setting deliberately unchanged.
 live={}
 for name in BASE:
  p=APP/name
  if not regular(p):fail("Live file missing: "+name)
  live[name]=blob(p)
 target={name:PAYLOAD[name] for name in BASE}
 if live not in (BASE,CURRENT,PUBLISHED,REELS,target):
  for name,h in live.items():
   if h not in {BASE[name],CURRENT[name],PUBLISHED[name],REELS[name],target[name]}:fail("Live base mismatch: "+name)
  fail("Mixed live versions; inspect before apply")
 for name,h in UNMODIFIED.items():
  p=APP/name
  if not regular(p) or blob(p)!=h:fail("Live dependency mismatch: "+name)
 if not regular(APP/LOGO) or hashlib.sha256((APP/LOGO).read_bytes()).hexdigest()!=LOGO_SHA:fail("Official logo mismatch")
 for binary in ("node","ffprobe","ffmpeg"):
  if not shutil.which(binary):fail(binary+" unavailable")
 # Existing paid in-flight submissions must not be interrupted. Read-only, no queue modifications.
 storage=info.get("NILI_STORAGE_ROOT") or info.get("env",{}).get("NILI_STORAGE_ROOT")
 match=re.search(r"(?m)^\s*(?:export\s+)?NILI_STORAGE_ROOT\s*=\s*(.*?)\s*$",env.read_text())
 if not storage and match:storage=match.group(1).strip("'\"")
 root=Path(storage or APP)
 if not root.is_absolute():root=APP/root
 private=root/"ai-private"
 for rel in ("video-queue.json","production/production-video-queue.json"):
  p=private/rel
  if p.exists():
   jobs=json.loads(p.read_text())
   if any(j.get("state") in ("submitting",) for j in jobs):fail("Video submission active; wait before deployment")
 p=private/"production/production-state.json"
 if p.exists():
  data=json.loads(p.read_text())
  if any(i.get("state") in ("preparing","publishing") or i.get("previewState")=="preparing" for b in data.get("batches",[]) for i in b.get("items",[])):fail("Production process active; wait")
 return info
def healthy_guard():return health()
def atomic(p,data,original):
 fd,t=tempfile.mkstemp(prefix=".nili-veo-",dir=p.parent)
 try:
  with os.fdopen(fd,"wb") as w:
   if original:os.fchown(w.fileno(),original.st_uid,original.st_gid)
   os.fchmod(w.fileno(),stat.S_IMODE(original.st_mode) if original else 0o644)
   w.write(data);w.flush();os.fsync(w.fileno())
  os.replace(t,p)
 finally:
  if os.path.exists(t):os.unlink(t)
def main():
 arg=argparse.ArgumentParser()
 arg.add_argument("--ref",required=True);arg.add_argument("--apply",action="store_true")
 args=arg.parse_args()
 if os.geteuid()!=0:fail("Root required")
 if not re.fullmatch(r"[a-f0-9]{40}",args.ref):fail("Immutable commit required")
 inspect()
 print("LIVE BASE / HEALTH / CONFIG PRESERVED: OK",flush=True)
 with tempfile.TemporaryDirectory(prefix="nili-veo-stage-") as td:
  stage=Path(td)
  for name,h in PAYLOAD.items():
   p=stage/name;p.parent.mkdir(parents=True,exist_ok=True)
   with urllib.request.urlopen(REPO+args.ref+"/"+name,timeout=60) as r:p.write_bytes(r.read())
   if blob(p)!=h:fail("Payload hash mismatch: "+name)
  for name in [*UNMODIFIED,LOGO]:
   p=stage/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(APP/name,p)
  for name in PAYLOAD:
   if name.endswith(".mjs"):run(["node","--check",str(stage/name)],cwd=stage)
  html=(stage/"admin.html").read_text()
  for i,m in enumerate(re.finditer(r"<script\b[^>]*>(.*?)</script>",html,re.I|re.S)):
   if m.group(1).strip():
    p=stage/("admin-check-"+str(i)+".js");p.write_text(m.group(1));run(["node","--check",str(p)],cwd=stage)
  run(["node","--test",*[str(stage/"ai"/n) for n in ("production-studio.test.mjs","video-master-prompt.test.mjs","production-integration.test.mjs","production-bridge.test.mjs","production-video-media.test.mjs")]],cwd=stage)
  print("PAYLOAD / 53 TESTS / ADMIN SYNTAX: OK",flush=True)
  if not args.apply:
   print("PRECHECK OK — no live files changed");return
  inspect()
  stamp=datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
  backup=Path("/root")/("nili-video-duration-backup-"+stamp);backup.mkdir(mode=0o700)
  old={}
  for name in BASE:
   p=APP/name
   if p.exists():
    target=backup/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,target)
    old[name]=(p.read_bytes(),p.stat())
   else:old[name]=None
  inspect()
  written=[]
  try:
   for name in BASE:
    if blob(APP/name)==PAYLOAD[name]:continue
    previous=old[name];atomic(APP/name,(stage/name).read_bytes(),previous[1] if previous else None);written.append(name)
   if written:run(["pm2","restart",NAME]);wait_health()
  except BaseException:
   for name in reversed(written):
    previous=old[name];p=APP/name
    if previous:atomic(p,*previous)
    else:p.unlink(missing_ok=True)
   run(["pm2","restart",NAME]);wait_health()
   print("ROLLBACK OK",flush=True);raise
  print("APPLY OK — API HTTP 200 — existing configuration preserved")
  print("BACKUP:",backup)
  print("Upload reviewed admin.html separately to Bluehost. No new video production or Instagram publication initiated by this installer.")
if __name__=="__main__":
 try:
  with open("/root/.nili-veo-install.lock","a") as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);main()
 except Exception as error:raise SystemExit("STOP: "+str(error))
