#!/usr/bin/env python3
import argparse, hashlib, os, re, shutil, stat, subprocess, tempfile, time, urllib.request
from pathlib import Path
from datetime import datetime
ROOT=Path("/opt/projects/niliskitchen").resolve()
TARGET=ROOT/"ai/production-bridge.mjs"
BASE="151017b1b44b329e922df0851db497fa7138ffb4"
EXPECTED="76da2440cfad8de4dfe7e39b98db015d0fcf0d8b"
def sha(data):return hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
def health():
 try:
  with urllib.request.urlopen("http://127.0.0.1:3000/health",timeout=3) as r:return r.status==200
 except Exception:return False
def restart():
 subprocess.run(["pm2","restart","niliskitchen-api"],check=True,timeout=60,cwd=ROOT)
 for _ in range(30):
  if health():return
  time.sleep(1)
 raise RuntimeError("API health failed")
def atomic(data,info):
 fd,tmp=tempfile.mkstemp(prefix=".bridge-",dir=TARGET.parent)
 try:
  with os.fdopen(fd,"wb") as f:
   os.fchown(f.fileno(),info.st_uid,info.st_gid);os.fchmod(f.fileno(),stat.S_IMODE(info.st_mode));f.write(data);f.flush();os.fsync(f.fileno())
  os.replace(tmp,TARGET)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)
def main():
 p=argparse.ArgumentParser();p.add_argument("--ref",required=True);p.add_argument("--apply",action="store_true");a=p.parse_args()
 if os.geteuid()!=0 or not re.fullmatch("[0-9a-f]{40}",a.ref):raise RuntimeError("Root and immutable commit required")
 if TARGET.is_symlink() or not TARGET.is_file():raise RuntimeError("Unexpected bridge module path")
 old=TARGET.read_bytes();info=TARGET.stat()
 if sha(old)!=BASE:raise RuntimeError("Live bridge base mismatch: "+sha(old))
 if not health():raise RuntimeError("Existing API health check failed")
 with tempfile.TemporaryDirectory() as d:
  stage=Path(d)/"production-bridge.mjs"
  with urllib.request.urlopen("https://raw.githubusercontent.com/Didi1967/Nili-s-Kitchen/"+a.ref+"/ai/production-bridge.mjs",timeout=60) as r:stage.write_bytes(r.read())
  payload=stage.read_bytes()
  if sha(payload)!=EXPECTED:raise RuntimeError("Payload mismatch")
  subprocess.run(["node","--check",str(stage)],check=True)
  if not a.apply:print("PRECHECK OK");return
  backup=Path("/root")/("nili-manual-bridge-"+datetime.now().strftime("%Y%m%d-%H%M%S"));backup.mkdir(mode=0o700)
  shutil.copy2(TARGET,backup/TARGET.name)
  if TARGET.read_bytes()!=old:raise RuntimeError("Live module changed during precheck")
  try:
   atomic(payload,info);restart()
  except BaseException:
   atomic(old,info);restart();print("ROLLBACK OK");raise
  print("APPLY OK — API HTTP 200");print("BACKUP:",backup)
if __name__=="__main__":
 try:main()
 except Exception as e:raise SystemExit("STOP: "+str(e))
