#!/usr/bin/env python3
"""Nili Admin simplified provider choice: guarded installation."""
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
BASE={'ai/runway-client.mjs': '7d8f7bc1b3afd4582457ea8c5ddaf977998743f3', 'ai/production-chat-package.mjs': 'd9671ec1fd4ff7eac9ea7d10e56f921d3d529d71', 'ai/production-studio.mjs': '597168785de354fd8a3f918b5b9a631608d78f62', 'ai/production-bridge.mjs': '76da2440cfad8de4dfe7e39b98db015d0fcf0d8b'}
PAYLOAD={'admin.html': '1dfd12f7e6e7f0dae49ba3e7a070ba9b34e7cc03', 'ai/runway-client.mjs': '5192d89f4d00d6786829345b000efc468075a34d', 'ai/production-chat-package.mjs': '3a0336e33fdb52a747343930f93d06ed5387ec11', 'ai/production-studio.mjs': '40f925015e4c95d6bbc32ede9528f6fa17578ec3', 'ai/production-bridge.mjs': '77c39df34a4495513c5cf3033af5469a904c8505', 'ai/runway-client.test.mjs': 'a95164e05ab389692b439e3fd3fa72f08f5991bc', 'ai/production-studio.test.mjs': 'ef8d245d0bcd3a097f29778826262653dedf0254', 'ai/production-integration.test.mjs': 'a1aa1ddc6fe66c2641972f1801587ff4d538a102', 'ai/production-video-media.test.mjs': 'c8a7af664bbf2db45e2cc2c7b8522f264c91f85e', 'ai/video-master-prompt.test.mjs': '32edc2ddbfd0de3134fb1eb00d764673ffb383b8', 'ai/production-bridge.test.mjs': 'ddd284c2e97aea426692db2e750441704f5d68d4'}
UNMODIFIED={'ai/production-integration.mjs': '0ee5aea74e1f2268a353f8137a8561c1e4d80a99', 'ai/video-queue.mjs': '17ab881a15bc3a07191d666c3ed963dd92804f74', 'ai/public-recipe-video.mjs': 'd7f98d9773a04512085ab439a6dbe8908735beb9', 'ai/production-video-media.mjs': 'bd97741e537c112eb48c232c0f6549245cf17b19', 'server.js': '3839b73dc71df84be6d69792b1930c56c9336c96', 'ai/production-catalog.mjs': 'afb938661f38c82a74c0292fa0a5eef8987cf68d', 'ai/professional-recipe.mjs': 'a6d777acb09905b505a6c339ddf1a5fd58468ac5', 'ai/production-content.mjs': 'd18dcf37ca70e5dda6a170a3b0767c6b603a3458', 'ai/production-excel-sync.mjs': 'de78ecdc08454bcf92ba1fe1d0bd31b2a1ee3d8e', 'ai/veo-client.mjs': 'af45a8db1bc2a51b953fd4dfbc348ed68c8c67d3', 'ai/video-master-prompt.mjs': '0077805decec7367df6949912e9149e9775a09c7', 'ai/production-editor.mjs': '7c7467fd96d6fb87cf6611b963375ba36fe29b5f', 'ai/production-routes.mjs': '1ee856784c8ecb8faab05298e141d8bd69c4b41c'}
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
  if BASE[name] is None and not p.exists() and not p.is_symlink():live[name]=None;continue
  if not regular(p):fail("Live file missing: "+name)
  live[name]=blob(p)
 target={name:PAYLOAD[name] for name in BASE}
 if live not in (BASE,target):
  for name,h in live.items():
   if h not in {BASE[name],target[name]}:fail("Live base mismatch: "+name)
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
   if any(j.get("state") in ("queued","submitting","submitted","running","uncertain") for j in jobs):fail("Video submission active; wait before deployment")
 p=private/"production/production-state.json"
 if p.exists():
  data=json.loads(p.read_text())
  if any(i.get("state") in ("approved","video","preparing","publishing") or i.get("previewState")=="preparing" for b in data.get("batches",[]) for i in b.get("items",[])):fail("Production process active; wait")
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
  run(["node","--test",*[str(stage/"ai"/n) for n in ("production-studio.test.mjs","video-master-prompt.test.mjs","production-integration.test.mjs","production-bridge.test.mjs","production-video-media.test.mjs","runway-client.test.mjs")]],cwd=stage)
  print("PAYLOAD / 69 TESTS / ADMIN SYNTAX: OK",flush=True)
  if not args.apply:
   print("PRECHECK OK — no live files changed");return
  inspect()
  stamp=datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
  backup=Path("/root")/("nili-admin-simple-backup-"+stamp);backup.mkdir(mode=0o700)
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
    if regular(APP/name) and blob(APP/name)==PAYLOAD[name]:continue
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
