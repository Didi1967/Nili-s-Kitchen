#!/usr/bin/env python3
"""Guarded Admin agent handoff, Excel sync and archive upgrade. Default PRECHECK only."""
import argparse, hashlib, json, os, pathlib, re, shutil, subprocess, tempfile, time, urllib.request, urllib.error

LIVE=pathlib.Path("/opt/projects/niliskitchen")
LIVE_ALIAS=pathlib.Path("/var/www/niliskitchen")
PROC="niliskitchen-api"
REPO="Didi1967/Nili-s-Kitchen"
OLD={'ai/production-studio.mjs': {'01818264a9a1a109d21ce41cb280e5b14d6a9883', '48865ebad897d2cb3fd2361d9346446128d745f0'}, 'ai/production-routes.mjs': {'59e356a0dd6057de6690b1915ef30ef028b49422', '923264e7aab658af9f5c3d47bad64e904a2b291e'}, 'ai/production-video-media.mjs': {'8f57512b040d73005113fa5efe51511008cce7f1', '7f9b6ea348e534ac293c69ff2406594de4b2d46c'}, 'ai/production-integration.mjs': {'8bd6fd2a002ca3e6593c0fb2a3789d589587c3fb'}, 'ai/production-excel-sync.mjs': None, 'ai/sync-production-excel.py': None}
NEW={'ai/production-studio.mjs': '48865ebad897d2cb3fd2361d9346446128d745f0', 'ai/production-routes.mjs': 'ae88fb1766ca4d79a1d4a3e98d998d0540a9e85b', 'ai/production-video-media.mjs': '7f9b6ea348e534ac293c69ff2406594de4b2d46c', 'ai/production-integration.mjs': 'f897a149845a8d0cfbeaccc4f805093c7e1d46d0', 'ai/production-excel-sync.mjs': 'b2090b8e4fab0499a00b223fbdc05a29c8fe1444', 'ai/sync-production-excel.py': '22e03ee2e1980b5defa60cc7529ca0243ab522a3'}
FILES=['ai/admin-routes.mjs', 'ai/integration.test.mjs', 'ai/modelark-client.mjs', 'ai/production-bridge.mjs', 'ai/production-bridge.test.mjs', 'ai/production-catalog.mjs', 'ai/production-catalog.test.mjs', 'ai/production-chat-package.mjs', 'ai/production-content.mjs', 'ai/production-editor.mjs', 'ai/production-integration.mjs', 'ai/production-integration.test.mjs', 'ai/production-routes.mjs', 'ai/production-studio.mjs', 'ai/production-studio.test.mjs', 'ai/production-video-media.mjs', 'ai/production-video-media.test.mjs', 'ai/professional-recipe.mjs', 'ai/professional-recipe.test.mjs', 'ai/recipe-draft-client.mjs', 'ai/video-master-prompt.mjs', 'ai/video-queue.mjs', 'ai/assets/nili-video-logo.webp', 'ai/public-recipe-video.mjs', 'ai/public-recipe-video.test.mjs', 'ai/production-excel-sync.mjs', 'ai/production-excel-sync.test.mjs', 'ai/sync-production-excel.py']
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
def check_state(paths,resume=False,expected=None):
 state,queue=paths
 if not state.is_file() or state.is_symlink():raise RuntimeError("Production state missing or symlink; no write")
 data=json.loads(state.read_text());items=[i for b in data["batches"] for i in b["items"]]
 if any(i.get("state") in {"approved","preparing","publishing"} for i in items):raise RuntimeError("Approved/preparing/publishing items exist; finish or reconcile before upgrade")
 jobs=[]
 if queue.exists():
  if queue.is_symlink():raise RuntimeError("Unexpected queue symlink")
  jobs=json.loads(queue.read_text())
  if not isinstance(jobs,list):raise RuntimeError("Invalid queue")
 if any(j.get("state") in {"submitting","submitted","running","uncertain"} for j in jobs):raise RuntimeError("Active/uncertain provider tasks exist; reconcile before upgrade")
 queued=[j for j in jobs if j.get("state")=="queued"];video=[i for i in items if i.get("state")=="video"]
 pending=[]
 if queued or video:
  if not resume:raise RuntimeError("Unsent approved tasks exist; use explicit --resume-approved-queued only if you want them to start after upgrade")
  if len(queued)!=len(video):raise RuntimeError("Unmatched queued tasks; reconcile before upgrade")
  for j in queued:
   matches=[i for i in video if i.get("jobId")==j.get("id")]
   if len(matches)!=1:raise RuntimeError("Unmatched queued task")
   i=matches[0]
   if (not i.get("approvedAt") or i.get("videoProvider") not in (None,"seedance") or i.get("videoCancelled") or i.get("localVideo") or i.get("publication") or i.get("submissionDay") or j.get("providerId") or j.get("referenceId")!=i.get("id") or not isinstance(i.get("videoPrompt"),str) or j.get("prompt")!=i["videoPrompt"].strip()):raise RuntimeError("Queued task not confirmed as an unsent approved Seedance task")
   pending.append((i["id"],j["id"]))
  if len(set(pending))!=len(pending):raise RuntimeError("Duplicate queued task")
 pending=tuple(sorted(pending))
 if expected is not None and pending!=expected:raise RuntimeError("Queued task set changed; rerun preflight")
 if pending:print("Existing approved UNSENT jobs preserved:",len(pending),"— may start automatically after restart; no duplicate job created",flush=True)
 else:print("Existing production state checked; no pending paid production",flush=True)
 return pending
def patch_server(data):
 if data.count(b'import {publishedVideoFile} from "./ai/public-recipe-video.mjs";')!=1 or data.count(b'app.get("/public-production-video/:id"')!=1:raise RuntimeError("Public-video backend must already be installed")
 return data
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
def check_master(root,paths,env):
 master=paths[0].parents[2]/"excel-master"/"nilis-kitchen-professional-master.xlsx"
 safe_path(master)
 headers=command(["node","--input-type=module","-e","import {HEADERS} from './ai/professional-recipe.mjs';console.log(JSON.stringify(HEADERS))"],cwd=root,capture=True)
 py=env.get("NILI_EXCEL_PYTHON") or command(["node","--input-type=module","-e","import fs from 'node:fs';import dotenv from 'dotenv';console.log(dotenv.parse(fs.readFileSync('.env')).NILI_EXCEL_PYTHON||'')"],cwd=LIVE,capture=True).strip() or "python3"
 result=subprocess.run([py,str(root/"ai/sync-production-excel.py"),str(master),str(root/"unused-backup"),"--check"],input=json.dumps({"headers":json.loads(headers),"rows":[]}),text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 if result.returncode or not json.loads(result.stdout).get("checked"):raise RuntimeError("Master workbook check failed; no live writes")
 print("MASTER_EXCEL_SCHEMA_OK — read only",flush=True)
def replace(target,data,meta):
 target.parent.mkdir(parents=True,exist_ok=True)
 fd,tmp=tempfile.mkstemp(prefix=".nili-video-",dir=target.parent)
 try:
  with os.fdopen(fd,"wb") as f:f.write(data);f.flush();os.fsync(f.fileno())
  os.chown(tmp,meta.st_uid,meta.st_gid);os.chmod(tmp,meta.st_mode&0o777);os.replace(tmp,target)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)
def main():
 ap=argparse.ArgumentParser();ap.add_argument("--ref",required=True);ap.add_argument("--apply",action="store_true");ap.add_argument("--resume-approved-queued",action="store_true");args=ap.parse_args()
 if not re.fullmatch(r"[0-9a-f]{40}",args.ref):raise RuntimeError("Pin an exact 40-character GitHub commit")
 if os.geteuid()!=0:raise RuntimeError("Run as existing root maintenance user")
 for exe in ["node","pm2","ffmpeg","ffprobe","python3"]:
  if not shutil.which(exe):raise RuntimeError("Missing prerequisite: "+exe)
 original_server=live_base();patched=patch_server(original_server)
 if not health():raise RuntimeError("Existing health/auth baseline failed")
 env=pm2env();paths=statefiles(env);pending=check_state(paths,args.resume_approved_queued)
 with tempfile.TemporaryDirectory(prefix="nili-video-precheck-") as d:
  root=pathlib.Path(d);download(args.ref,root);check_master(root,paths,env)
  (root/"server.mjs").write_bytes(patched);command(["node","--check",str(root/"server.mjs")])
  print("PRECHECK OK — no live writes, no provider calls; candidate verified.",flush=True)
  if not args.apply:return
  if input("Type APPLY to install backend and resume the "+str(len(pending))+" previously approved queued job(s): " if pending else "Type APPLY to install backend (no video generation): ").strip()!="APPLY":return
  if live_base()!=original_server or not health():raise RuntimeError("Live source changed since inspection")
  check_state(statefiles(pm2env()),args.resume_approved_queued,pending)
  backup=pathlib.Path(tempfile.mkdtemp(prefix="nili-agent-completion-backup-",dir="/root"));os.chmod(backup,0o700)
  original={};written=[];stopped=False
  try:
   command(["pm2","stop",PROC]);stopped=True
   if live_base()!=original_server:raise RuntimeError("Live source changed during stop")
   check_state(paths,args.resume_approved_queued,pending);check_master(root,paths,env)
   for name in ["server.js",*OLD]:
    p=LIVE/name
    if p.exists():
     original[name]=(p.read_bytes(),p.stat());target=backup/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,target);os.chmod(target,0o600)
   for n,p in enumerate(paths):
    if p.exists():shutil.copy2(p,backup/("state-reference-"+str(n)+".json"));os.chmod(backup/("state-reference-"+str(n)+".json"),0o600)
   print("BACKUP READY:",backup,flush=True)
   for name in NEW:
    written.append(name);replace(LIVE/name,(root/name).read_bytes(),original.get(name,original["server.js"])[1])
   command(["pm2","restart",PROC])
   if not wait_health():raise RuntimeError("Post-restart health/auth failed")
   print("AGENT_BACKEND_INSTALLED; HEALTH_200; ADMIN_AUTH_401. Upload Admin V12 separately. Previously approved jobs may resume: "+str(len(pending)),flush=True)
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
