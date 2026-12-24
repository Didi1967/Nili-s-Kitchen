#!/usr/bin/env python3
"""Guarded upgrade of an existing Nili bridge. Default PRECHECK only."""
import argparse, hashlib, json, os, pathlib, re, shutil, subprocess, tempfile, time, urllib.request, urllib.error

LIVE=pathlib.Path("/opt/projects/niliskitchen")
LIVE_ALIAS=pathlib.Path("/var/www/niliskitchen")
PROC="niliskitchen-api"
REPO="Didi1967/Nili-s-Kitchen"
OLD={
 "ai/modelark-client.mjs":{"7ad959d97d3d040f85e1c72ad3d4216c08d717fb","241f1571d7e12a439fa2006c010e453cc65cc7e3"},
 "ai/video-queue.mjs":{"b1f27243bbcde8266cf8c7fd0f1ee600595648bf","ee4bf9df5e722522e79dadd48aab2fd1c1f726a6"},
 "ai/production-studio.mjs":{"59ec366573fe5e84108f04478b7d12cea6edad98"},
 "ai/production-integration.mjs":{"1a7d09c8087d92aef034ab802dd45e6189f1fef3"},
 "ai/production-routes.mjs":{"8c37cd9db4802052dd7638a932970f1f45b8c37f"},
 "ai/video-master-prompt.mjs":None,"ai/production-video-media.mjs":None,"ai/assets/nili-video-logo.webp":None,
}
NEW={'ai/modelark-client.mjs': 'd95c6e72564a3ff7899d1c7701d2071664c4a5de', 'ai/video-queue.mjs': '6159f4f1329a98974550db3b04c845f54cf725c1', 'ai/production-studio.mjs': '4cd439b9dd04ab4f82d7fe62f26966394b430d09', 'ai/production-integration.mjs': 'e400939182a0b4a8a4377029f1313daf1d8b188d', 'ai/production-routes.mjs': 'be9f1f746efbf820dd69672132ea3fae546b37d6', 'ai/video-master-prompt.mjs': '89c36dcdeb6b09a886b591368c3e2cf4b5280cd3', 'ai/production-video-media.mjs': '0a3bece0a0a2c226f9ca7d5c1403b4d0d299c7a6', 'ai/assets/nili-video-logo.webp': 'de7ae0fa4e7b7b8a3dbf801c5f08aa99cc75e3a2'}
FILES=['ai/admin-routes.mjs', 'ai/integration.test.mjs', 'ai/modelark-client.mjs', 'ai/production-bridge.mjs', 'ai/production-bridge.test.mjs', 'ai/production-catalog.mjs', 'ai/production-catalog.test.mjs', 'ai/production-chat-package.mjs', 'ai/production-content.mjs', 'ai/production-editor.mjs', 'ai/production-integration.mjs', 'ai/production-integration.test.mjs', 'ai/production-routes.mjs', 'ai/production-studio.mjs', 'ai/production-studio.test.mjs', 'ai/production-video-media.mjs', 'ai/production-video-media.test.mjs', 'ai/professional-recipe.mjs', 'ai/professional-recipe.test.mjs', 'ai/recipe-draft-client.mjs', 'ai/video-master-prompt.mjs', 'ai/video-queue.mjs', 'ai/assets/nili-video-logo.webp']
def blob(data):return hashlib.sha1(("blob %d\0"%len(data)).encode()+data).hexdigest()
def command(args,cwd=None,capture=False):
 p=subprocess.run(args,cwd=cwd,text=True,stdout=subprocess.PIPE if capture else None,stderr=subprocess.PIPE if capture else None)
 if p.returncode:raise RuntimeError("Command failed: "+args[0])
 return p.stdout if capture else ""
def health():
 def code(url):
  try:
   with urllib.request.urlopen("http://127.0.0.1:3000"+url,timeout=5) as r:return r.status
  except urllib.error.HTTPError as e:return e.code
  except OSError:return 0
 return code("/health")==200 and code("/admin/ai/production")==401
def wait_health():
 for _ in range(30):
  if health():return True
  time.sleep(1)
 return False
def pm2env():
 matches=[p for p in json.loads(command(["pm2","jlist"],capture=True)) if p.get("name")==PROC]
 if len(matches)!=1:raise RuntimeError("Expected exactly one PM2 process")
 e=matches[0]["pm2_env"]
 if e.get("status")!="online" or pathlib.Path(e.get("pm_exec_path","")).resolve()!=(LIVE/"server.js").resolve() or pathlib.Path(e.get("pm_cwd","")).resolve()!=LIVE.resolve():raise RuntimeError("PM2 path/status mismatch")
 if e.get("exec_mode") not in (None,"fork_mode"):raise RuntimeError("Expected a single fork process")
 return {**e,**(e.get("env") or {})}
def statefiles(env):
 # Read only NILI_STORAGE_ROOT; never print .env or process credentials.
 value=env.get("NILI_STORAGE_ROOT")
 if not value:
  value=command(["node","--input-type=module","-e","import fs from 'node:fs';import dotenv from 'dotenv';console.log(dotenv.parse(fs.readFileSync('.env')).NILI_STORAGE_ROOT||'')"],cwd=LIVE,capture=True).strip()
 root=pathlib.Path(value or str(LIVE));root=root if root.is_absolute() else LIVE/root
 return root.resolve()/"ai-private"/"production"/"production-state.json",root.resolve()/"ai-private"/"production"/"production-video-queue.json"
def check_state(paths):
 state,queue=paths
 if not state.is_file() or state.is_symlink():raise RuntimeError("Production state missing or symlink; no write")
 data=json.loads(state.read_text());items=[i for b in data["batches"] for i in b["items"]]
 if any(i.get("state") in {"approved","preparing","video","publishing"} for i in items):raise RuntimeError("Approved/running production items exist; finish or reconcile before upgrade")
 if queue.exists():
  if queue.is_symlink():raise RuntimeError("Unexpected queue symlink")
  jobs=json.loads(queue.read_text())
  if any(j.get("state") in {"queued","submitting","submitted","running","uncertain"} for j in jobs):raise RuntimeError("Active/uncertain provider tasks exist; reconcile before upgrade")
 print("Existing production state checked; no pending paid production",flush=True)
def patch_server(data):
 # Insert exactly one upload middleware; preserve every other live byte.
 anchor=b'photoUpload:multer({storage:multer.memoryStorage(),limits:{fileSize:20*1024*1024,files:1}}).single("photo"),'
 if data.count(anchor)!=1 or b'videoUpload:multer(' in data or b'createProductionIntegration({' not in data:raise RuntimeError("Live server mount mismatch")
 newline=b'\r\n' if b'\r\n' in data else b'\n'
 return data.replace(anchor,anchor+newline+b'      videoUpload:multer({storage:multer.memoryStorage(),limits:{fileSize:40*1024*1024,files:1}}).single("video"),',1)
def safe_path(p):
 for q in [p,*p.parents]:
  if q.is_symlink():raise RuntimeError("Unexpected symlink in candidate or live path")
def live_base():
 if LIVE_ALIAS.resolve(strict=True)!=LIVE:raise RuntimeError("Live alias no longer points to verified project directory")
 safe_path(LIVE)
 for name,expected in OLD.items():
  p=LIVE/name;safe_path(p)
  if expected is None:
   if p.exists():raise RuntimeError("Unexpected existing file: "+name)
  elif not p.is_file() or blob(p.read_bytes()) not in expected:raise RuntimeError("Live base mismatch: "+name)
 safe_path(LIVE/"server.js");return (LIVE/"server.js").read_bytes()
def download(ref,root):
 for name in FILES:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True)
  url="https://raw.githubusercontent.com/"+REPO+"/"+ref+"/"+name
  with urllib.request.urlopen(url,timeout=30) as r:data=r.read(4*1024*1024+1)
  if len(data)>4*1024*1024:raise RuntimeError("Candidate file too large")
  if name in NEW and blob(data)!=NEW[name]:raise RuntimeError("Candidate hash mismatch: "+name)
  target.write_bytes(data)
  if name.endswith(".mjs"):command(["node","--check",str(target)])
 command(["node","--test",*map(str,sorted((root/"ai").glob("*.test.mjs")))],cwd=root)
def replace(target,data,meta):
 target.parent.mkdir(parents=True,exist_ok=True)
 fd,tmp=tempfile.mkstemp(prefix=".nili-video-",dir=target.parent)
 try:
  with os.fdopen(fd,"wb") as f:f.write(data);f.flush();os.fsync(f.fileno())
  os.chown(tmp,meta.st_uid,meta.st_gid);os.chmod(tmp,meta.st_mode&0o777);os.replace(tmp,target)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)
def main():
 ap=argparse.ArgumentParser();ap.add_argument("--ref",required=True);ap.add_argument("--apply",action="store_true");args=ap.parse_args()
 if not re.fullmatch(r"[0-9a-f]{40}",args.ref):raise RuntimeError("Pin an exact 40-character GitHub commit")
 if os.geteuid()!=0:raise RuntimeError("Run as existing root maintenance user")
 for exe in ["node","pm2","ffmpeg","ffprobe"]:
  if not shutil.which(exe):raise RuntimeError("Missing prerequisite: "+exe)
 original_server=live_base();patched=patch_server(original_server)
 if not health():raise RuntimeError("Existing health/auth baseline failed")
 env=pm2env();paths=statefiles(env);check_state(paths)
 with tempfile.TemporaryDirectory(prefix="nili-video-precheck-") as d:
  root=pathlib.Path(d);download(args.ref,root)
  (root/"server.mjs").write_bytes(patched);command(["node","--check",str(root/"server.mjs")])
  print("PRECHECK OK — no live writes, no provider calls; candidate verified.",flush=True)
  if not args.apply:return
  if input("Type APPLY to install backend (no video generation): ").strip()!="APPLY":return
  if live_base()!=original_server or not health():raise RuntimeError("Live source changed since inspection")
  check_state(statefiles(pm2env()))
  backup=pathlib.Path(tempfile.mkdtemp(prefix="nili-video-backup-",dir="/root"));os.chmod(backup,0o700)
  original={};written=[];stopped=False
  try:
   command(["pm2","stop",PROC]);stopped=True
   if live_base()!=original_server:raise RuntimeError("Live source changed during stop")
   check_state(paths)
   for name in ["server.js",*OLD]:
    p=LIVE/name
    if p.exists():
     original[name]=(p.read_bytes(),p.stat());target=backup/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,target);os.chmod(target,0o600)
   for n,p in enumerate(paths):
    if p.exists():shutil.copy2(p,backup/("state-reference-"+str(n)+".json"));os.chmod(backup/("state-reference-"+str(n)+".json"),0o600)
   print("BACKUP READY:",backup,flush=True)
   for name in NEW:
    written.append(name);replace(LIVE/name,(root/name).read_bytes(),original.get(name,original["ai/production-integration.mjs"])[1])
   written.append("server.js");replace(LIVE/"server.js",patched,original["server.js"][1])
   command(["pm2","restart",PROC])
   if not wait_health():raise RuntimeError("Post-restart health/auth failed")
   print("VIDEO_BACKEND_INSTALLED; HEALTH_200; ADMIN_AUTH_401. Upload reviewed Admin HTML separately. No paid task requested.",flush=True)
  except Exception:
   for name in reversed(written):
    if name in original:replace(LIVE/name,*original[name])
    else:(LIVE/name).unlink(missing_ok=True)
   if stopped:
    command(["pm2","restart",PROC])
    if not wait_health():raise RuntimeError("Rollback health unverified")
   raise
if __name__=="__main__":
 try:main()
 except Exception as e:
  print("STOP:",str(e) if isinstance(e,RuntimeError) else type(e).__name__)
  raise SystemExit(1)
