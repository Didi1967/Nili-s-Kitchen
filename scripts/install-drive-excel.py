#!/usr/bin/env python3
"""Install the reviewed Drive integration; defaults to read-only precheck."""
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

REPO = "https://raw.githubusercontent.com/Didi1967/Nili-s-Kitchen/"
LIVE_SERVER = "3720bd2f980c0bfd513a506d00723da440045cb3"
PAYLOAD = {
    "server.js": "3839b73dc71df84be6d69792b1930c56c9336c96",
    "ai/drive-excel-sync.mjs": "cb603a9758d086854219c6b24534a77ecd1c562f",
    "card-localization-validation.mjs": "ee2d5329b62f041ae5bce8f7f071956dde031073",
    "tests/drive-excel-sync.test.mjs": "1cff07891ed51347e0da38cfe148e41504c04cfc",
}
APP = Path("/opt/projects/niliskitchen").resolve()
NAME = "niliskitchen-api"
CONFIG = Path("/root/nili-drive-rclone.conf")
MAIN = "nilis-kitchen-recipes.xlsx"

def fail(message):
    raise RuntimeError(message)

def blob(path):
    data = path.read_bytes()
    return hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()

def regular(path):
    return path.is_file() and not path.is_symlink()

def run(args, timeout=60, cwd=APP):
    result = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        fail(f"{args[0]} failed (exit {result.returncode})")
    return result.stdout

def remote_md5(item):
    hashes=item.get("Hashes",{})
    candidate=str(hashes.get("md5") or hashes.get("MD5") or "").lower()
    return candidate if re.fullmatch(r"[a-f0-9]{32}",candidate) else None

def pm2_info():
    matches = [p for p in json.loads(run(["pm2","jlist"])) if p.get("name")==NAME]
    if len(matches)!=1:
        fail("PM2 app is not unique")
    info=matches[0]["pm2_env"]
    if info.get("status")!="online" or Path(info["pm_exec_path"]).resolve()!=APP/"server.js":
        fail("Unexpected PM2 process or status")
    return info

def healthy():
    try:
        with urllib.request.urlopen("http://127.0.0.1:3000/health", timeout=3) as response:
            return response.status==200
    except Exception:
        return False

def wait_health():
    for _ in range(25):
        if healthy():
            pm2_info()
            return
        time.sleep(1)
    fail("API health did not recover")

def atomic(path, data, original=None):
    mode = stat.S_IMODE(original.st_mode) if original else 0o644
    fd, name=tempfile.mkstemp(prefix=".nili-install-",dir=path.parent)
    try:
        with os.fdopen(fd,"wb") as output:
            if original:
                os.fchown(output.fileno(),original.st_uid,original.st_gid)
            os.fchmod(output.fileno(),mode)
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        os.replace(name,path)
    finally:
        if os.path.exists(name):
            os.unlink(name)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--ref",required=True)
    parser.add_argument("--folder-id",required=True)
    parser.add_argument("--file-id",required=True)
    parser.add_argument("--apply",action="store_true")
    args=parser.parse_args()
    if os.geteuid()!=0:
        fail("Root required")
    if not re.fullmatch("[a-f0-9]{40}",args.ref):
        fail("Use an immutable commit SHA")
    for value in (args.folder_id,args.file_id):
        if not re.fullmatch("[A-Za-z0-9_-]{10,200}",value):
            fail("Invalid Drive ID")
    values={
        "NILI_DRIVE_EXCEL_ENABLED":"true",
        "NILI_DRIVE_CONFIG":str(CONFIG),
        "NILI_DRIVE_FOLDER_ID":args.folder_id,
        "NILI_DRIVE_FILE_ID":args.file_id,
    }
    env=APP/".env"
    server=APP/"server.js"
    card=APP/"card-localization-validation.mjs"
    drive=APP/"ai/drive-excel-sync.mjs"
    if not regular(server) or blob(server)!=LIVE_SERVER:
        fail("Live server.js base mismatch")
    if not regular(card) or blob(card)!=PAYLOAD[card.name]:
        fail("Live translation validation module mismatch")
    if drive.exists() or drive.is_symlink():
        fail("Drive module already exists; inspect before retrying")
    if not regular(env):
        fail("Existing regular .env required")
    if not regular(CONFIG) or CONFIG.stat().st_uid!=0 or CONFIG.stat().st_mode&0o077:
        fail("Drive config must be root-owned and private")
    if not (APP/"export-professional-workbook.py").is_file():
        fail("Excel exporter missing")
    info=pm2_info()
    for key,value in values.items():
        for candidate in (info.get(key),info.get("env",{}).get(key)):
            if candidate is not None and str(candidate)!=value:
                fail(f"Conflicting PM2 environment key {key}")
    if not healthy():
        fail("Existing API health check failed")
    files=json.loads(run(["rclone","--config",str(CONFIG),"--drive-root-folder-id",args.folder_id,
                          "lsjson","nilidrive:","--files-only","--max-depth","1","--hash"],timeout=90))
    canonical=[item for item in files if item.get("Name")==MAIN]
    if len(canonical)!=1 or canonical[0].get("ID")!=args.file_id or not remote_md5(canonical[0]):
        fail("Canonical Drive identity or checksum mismatch")
    print("DRIVE ID AND CHECKSUM: OK",flush=True)
    with tempfile.TemporaryDirectory(prefix="nili-drive-stage-") as tmp:
        stage=Path(tmp)
        for name,expected in PAYLOAD.items():
            target=stage/name
            target.parent.mkdir(parents=True,exist_ok=True)
            with urllib.request.urlopen(REPO+args.ref+"/"+name,timeout=60) as response:
                target.write_bytes(response.read())
            if blob(target)!=expected:
                fail("Payload hash mismatch: "+name)
        shutil.copyfile(stage/"server.js",stage/"server.mjs")
        run(["node","--check",str(stage/"server.mjs")],cwd=stage)
        run(["node","--check",str(stage/"card-localization-validation.mjs")],cwd=stage)
        run(["node","--test",str(stage/"tests/drive-excel-sync.test.mjs")],cwd=stage)
        print("PAYLOAD AND 5 DRIVE TESTS: OK",flush=True)
        if not args.apply:
            print("PRECHECK OK — no live files or Drive data changed")
            return
        stamp=datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        backup=Path("/root")/("nili-drive-excel-backup-"+stamp)
        backup.mkdir(mode=0o700)
        shutil.copy2(server,backup/"server.js")
        shutil.copy2(env,backup/".env")
        server_stat=server.stat()
        env_stat=env.stat()
        original_server=server.read_bytes()
        original_env=env.read_bytes()
        # Remove only managed keys; never expose unrelated environment values.
        old_text=original_env.decode("utf-8")
        kept=[line for line in old_text.splitlines(keepends=True) if not any(
            re.match(r"^\s*(?:export\s+)?"+key+r"\s*=",line) for key in values)]
        env_text="".join(kept).rstrip("\r\n")+"\n"+"\n".join(f"{k}={v}" for k,v in values.items())+"\n"
        if blob(server)!=LIVE_SERVER or blob(card)!=PAYLOAD[card.name] or env.read_bytes()!=original_env or drive.exists():
            fail("Live files changed during precheck")
        try:
            atomic(drive,(stage/"ai/drive-excel-sync.mjs").read_bytes(),server_stat)
            atomic(server,(stage/"server.js").read_bytes(),server_stat)
            atomic(env,env_text.encode(),env_stat)
            run(["pm2","restart",NAME],timeout=60)
            wait_health()
        except BaseException:
            atomic(server,original_server,server_stat)
            atomic(env,original_env,env_stat)
            drive.unlink(missing_ok=True)
            run(["pm2","restart",NAME],timeout=60)
            wait_health()
            print("ROLLBACK OK",flush=True)
            raise
        print("APPLY OK — API HTTP 200")
        print("BACKUP:",backup)
        print("Drive synchronizes after 60 seconds; verify in Admin before declaring end-to-end success.")

if __name__=="__main__":
    try:
        with open("/root/.nili-drive-install.lock","a") as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            main()
    except Exception as error:
        raise SystemExit("STOP: "+str(error))
