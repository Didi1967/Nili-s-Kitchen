#!/usr/bin/env python3
"""Contabo upgrade: default read-only checks; --apply requires an explicit confirmation."""
import argparse, datetime, getpass, hashlib, json, os, pathlib, re, shutil, subprocess, tempfile, time, urllib.error, urllib.parse, urllib.request

REPO = "Didi1967/Nili-Production-Bridge"
LIVE = pathlib.Path("/var/www/niliskitchen")
ROOT = pathlib.Path(__file__).resolve().parent.parent
PROC = "niliskitchen-api"
OLD = {
    "ai/production-studio.mjs": "d0abf1a8c035c5cfa10aad2c37be6f517680de2b",
    "ai/production-integration.mjs": "a07a4fa889e293388cf71e8161196406e1c0da20",
    "ai/production-routes.mjs": "74e27d241af022b42889653c03ee529fc45b441b",
    "ai/production-bridge.mjs": None,
}
NEW = {
    "ai/production-studio.mjs": "59ec366573fe5e84108f04478b7d12cea6edad98",
    "ai/production-integration.mjs": "1a7d09c8087d92aef034ab802dd45e6189f1fef3",
    "ai/production-routes.mjs": "8c37cd9db4802052dd7638a932970f1f45b8c37f",
    "ai/production-bridge.mjs": "9b1221afc2f7f3e4c86f4b5c896a65745e941dae",
}
FLAGS = {
    "NILI_AI_ENABLED": "true",
    "NILI_PRODUCTION_ENABLED": "true",
    "NILI_PRODUCTION_CHAT_MODE": "true",
    "NILI_PRODUCTION_PREVIEW_PHOTOS": "false",
    "NILI_PRODUCTION_MANUAL_API": "false",
    "NILI_PRODUCTION_BRIDGE_ENABLED": "true",
    "NILI_PRODUCTION_BRIDGE_REPO": REPO,
}
PROTECTED_KEYS = {*FLAGS, "NILI_PRODUCTION_BRIDGE_TOKEN", "NILI_PRODUCTION_CHAT_URL"}


def digest(data):
    return hashlib.sha1(("blob %d\0" % len(data)).encode() + data).hexdigest()


def command(args, cwd=None, capture=False):
    result = subprocess.run(args, cwd=cwd, capture_output=capture, text=True)
    if result.returncode:
        raise RuntimeError("Command failed: " + args[0])
    return result.stdout if capture else None


def status(path):
    try:
        with urllib.request.urlopen("http://127.0.0.1:3000" + path, timeout=5) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except OSError:
        return 0


def check_pm2():
    processes = json.loads(command(["pm2", "jlist"], capture=True))
    matches = [p for p in processes if p.get("name") == PROC]
    if len(matches) != 1:
        raise RuntimeError("Expected exactly one niliskitchen-api process")
    env = matches[0].get("pm2_env", {})
    if env.get("status") != "online" or pathlib.Path(env.get("pm_exec_path", "")).resolve() != (LIVE / "server.js").resolve() or pathlib.Path(env.get("pm_cwd", "")).resolve() != LIVE.resolve():
        raise RuntimeError("PM2 process path/status mismatch")
    # External overrides could prevent .env from controlling the new mode.
    inherited = {**env, **(env.get("env") or {})}
    for k in PROTECTED_KEYS:
        if k in inherited and (k not in FLAGS or str(inherited[k]).lower() != FLAGS[k].lower()):
            raise RuntimeError("Conflicting PM2 environment override: " + k)


def checks():
    if not LIVE.is_dir() or not (LIVE / ".env").is_file():
        raise RuntimeError("Live path or .env missing")
    if (LIVE / ".env").is_symlink() or (LIVE / "ai").is_symlink():
        raise RuntimeError("Unexpected symlink")
    for name, expected in OLD.items():
        p = LIVE / name
        if p.is_symlink() or (expected is None and p.exists()) or (expected is not None and (not p.is_file() or digest(p.read_bytes()) != expected)):
            raise RuntimeError("Live base mismatch; stopped before writing: " + name)
    for name, expected in NEW.items():
        if digest((ROOT / name).read_bytes()) != expected:
            raise RuntimeError("Candidate checksum mismatch: " + name)
    server = (LIVE / "server.js").read_text()
    if "createProductionIntegration({" not in server or not re.search(r"mountProductionRoutes\(app,\s*\{\s*\.\.\.production\s*,\s*enabled\s*:\s*true", server):
        raise RuntimeError("Unexpected live production mount")
    check_pm2()
    if status("/health") != 200 or status("/admin/ai/production") != 401:
        raise RuntimeError("Live health/auth baseline failed")
    for name in NEW:
        command(["node", "--check", str(ROOT / name)])
    command(["node", "--check", str(LIVE / "server.js")])
    command(["node", "--test", *map(str, sorted((ROOT / "ai").glob("*.test.mjs")))], cwd=ROOT)
    print("PRECHECK OK - live base, candidate tests, PM2, health and auth verified. No live files changed.", flush=True)


def configure():
    token = getpass.getpass("New GitHub read-only token (hidden): ").strip()
    if not re.fullmatch(r"github_pat_[A-Za-z0-9_]+", token):
        raise RuntimeError("Expected a fine-grained GitHub token")
    address = input("Exact ChatGPT conversation URL: ").strip()
    parsed = urllib.parse.urlparse(address)
    if parsed.scheme != "https" or parsed.netloc != "chatgpt.com" or not re.fullmatch(r"/(?:g/[^/]+/)?c/[A-Za-z0-9-]+/?", parsed.path):
        raise RuntimeError("Expected exact private conversation URL, not a share link")
    address = urllib.parse.urlunparse((parsed.scheme, parsed.netloc, parsed.path, "", "", ""))
    def api(suffix):
        request = urllib.request.Request("https://api.github.com/repos/" + REPO + suffix, headers={
            "Authorization":"Bearer " + token, "Accept":"application/vnd.github+json", "User-Agent":"Nili-Bridge-Installer",
        })
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.load(response)
    info = api("")
    ref = api("/git/ref/heads/main")
    if info.get("private") is not True or info.get("full_name","").lower() != REPO.lower() or ref.get("object",{}).get("type") != "commit":
        raise RuntimeError("Private mailbox or ref verification failed")
    print("PRIVATE MAILBOX READ OK", flush=True)
    return {**FLAGS, "NILI_PRODUCTION_BRIDGE_TOKEN": token, "NILI_PRODUCTION_CHAT_URL": address}


def rewrite_env(original, values):
    # Preserve unrelated .env lines verbatim, replace only named settings once.
    pattern = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=")
    lines, seen = [], set()
    for line in original.splitlines(keepends=True):
        m = pattern.match(line)
        if m and m.group(1) in values:
            k=m.group(1)
            if k not in seen:
                lines.append(k+"="+values[k]+"\n"); seen.add(k)
        else:
            lines.append(line)
    if lines and not lines[-1].endswith("\n"):
        lines[-1]+="\n"
    lines.extend(k+"="+v+"\n" for k,v in values.items() if k not in seen)
    return "".join(lines)


def replace_file(target, data, metadata, secret=False):
    fd, name = tempfile.mkstemp(prefix=".nili-bridge-", dir=target.parent)
    try:
        with os.fdopen(fd,"wb") as output:
            output.write(data)
            output.flush(); os.fsync(output.fileno())
        os.chown(name, metadata.st_uid, metadata.st_gid)
        os.chmod(name, 0o600 if secret else metadata.st_mode & 0o777)
        os.replace(name,target)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def health_after_restart():
    for _ in range(30):
        if status("/health") == 200 and status("/admin/ai/production") == 401:
            return True
        time.sleep(1)
    return False


def apply():
    if input("Type APPLY to authorize live update: ").strip() != "APPLY":
        print("Cancelled: no live change.")
        return
    values = configure()
    checks() # recheck immediately before mutation, after prompts
    backup = pathlib.Path(tempfile.mkdtemp(prefix="nili-chat-bridge-backup-", dir="/root"))
    os.chmod(backup,0o700)
    original = {}
    for name in [*OLD, ".env"]:
        p = LIVE/name
        if p.exists():
            target = backup/name
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(p,target)
            os.chmod(target,0o600)
            original[name] = (p.read_bytes(), p.stat())
    print("BACKUP READY:",backup,flush=True)
    written=[]
    try:
        for name in NEW:
            written.append(name)
            reference=original.get(name,original["ai/production-integration.mjs"])[1]
            replace_file(LIVE/name,(ROOT/name).read_bytes(),reference)
        written.append(".env")
        updated=rewrite_env(original[".env"][0].decode("utf-8"),values)
        replace_file(LIVE/".env",updated.encode(),original[".env"][1],secret=True)
        command(["pm2","restart",PROC])
        if not health_after_restart():
            raise RuntimeError("Post-restart health or auth check failed")
        print("BRIDGE BACKEND INSTALLED - HEALTH HTTP 200, UNAUTH ADMIN HTTP 401. Upload reviewed Admin HTML next. No recipe/provider call started.")
    except Exception:
        for name in reversed(written):
            if name in original:
                data,metadata=original[name]
                replace_file(LIVE/name,data,metadata,secret=(name==".env"))
            elif (LIVE/name).exists():
                (LIVE/name).unlink()
        command(["pm2","restart",PROC])
        if not health_after_restart():
            raise RuntimeError("Rollback restored files but health could not be confirmed; inspect PM2")
        print("UPDATE FAILED - backup restored and health verified.")
        raise


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--apply",action="store_true",help="Write live files after explicit APPLY confirmation")
    args=parser.parse_args()
    try:
        checks()
        if args.apply:
            apply()
    except Exception as error:
        # Never print a provider request or secret-bearing traceback.
        if isinstance(error, urllib.error.HTTPError):
            print("STOP: GitHub HTTP",error.code)
        elif isinstance(error, RuntimeError):
            print("STOP:",str(error))
        else:
            print("STOP:",type(error).__name__)
        raise SystemExit(1)
