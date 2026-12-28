#!/usr/bin/env python3
"""Append published production rows to only the existing 43-column intake sheet.
All non-target ZIP members are copied exactly; the original workbook is backed up.
"""
import copy, hashlib, io, json, os, pathlib, posixpath, re, sys, tempfile, uuid, zipfile, signal

def interrupted(signum, frame):
    raise InterruptedError("Excel sync interrupted")

signal.signal(signal.SIGTERM, interrupted)
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
from openpyxl import load_workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.utils.cell import get_column_letter, range_boundaries

SHEET = "Yeni Tarif Yükleme"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
def resolve(base, target):
    p = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join(posixpath.dirname(base), target))
    if p.startswith("../") or not p.startswith("xl/"): raise ValueError("Unsafe workbook relationship")
    return p
def rels(z, part):
    p=posixpath.join(posixpath.dirname(part), "_rels",posixpath.basename(part)+".rels")
    if p not in z.namelist(): return {}
    return {x.get("Id"):resolve(part,x.get("Target")) for x in ET.fromstring(z.read(p)) if x.get("TargetMode")!="External"}
def normalize(v):
    import unicodedata
    v=unicodedata.normalize("NFKD",str(v or "")).casefold().replace("ı","i").replace("đ","d").replace("ł","l")
    return "".join(x for x in v if x.isalnum())
def val(v): return "" if v is None else str(v)
def ref_update(xml,tag,old,new):
    pat=r'(<(?:[\w.-]+:)?'+tag+r'\b[^>]*?\bref=")'+re.escape(old)+r'(")'
    out,count=re.subn(pat,lambda m:m[1]+new+m[2],xml,count=1)
    if count!=1: raise ValueError("Workbook range mismatch: "+tag)
    return out
def extend_ref(ref,end,header=False):
    a,b,c,d=range_boundaries(ref)
    if header and (a,b,c)!=(1,3,43): raise ValueError("Unexpected intake table range")
    return f"{get_column_letter(a)}{b}:{get_column_letter(c)}{max(d,end)}"
def sync(master,backup,headers,rows,check=False):
    master=pathlib.Path(master);backup=pathlib.Path(backup)
    if master.is_symlink() or not master.is_file(): raise ValueError("Master missing or symlink")
    original=master.read_bytes();digest=hashlib.sha256(original).hexdigest()
    wb=load_workbook(io.BytesIO(original),data_only=False,keep_links=True)
    if not all(x in wb.sheetnames for x in ("Tarifler",SHEET,"Sisteme Aktarım","Harici Tarif Arşivi")): raise ValueError("Missing catalog sheet")
    ws=wb[SHEET]
    if len(headers)!=43 or [val(ws.cell(3,c).value) for c in range(1,44)]!=headers or any(ws.cell(3,c).value is not None for c in range(44,ws.max_column+1)): raise ValueError("Unexpected intake header")
    if ws.max_row>100000 or ws.max_column>100: raise ValueError("Unexpected intake dimensions")
    indices={h:i for i,h in enumerate(headers)}
    for h in ("Recipe ID","System Key","Orijinal Ad","Türkçe Ad","Ana Ülke","Yayına Açık"): 
        if h not in indices: raise ValueError("Missing required header")
    keys={}; titles={}; last=3
    for n,r in enumerate(ws.iter_rows(min_row=4,values_only=True),4):
        if not any(x is not None and x!="" for x in r): continue
        last=n
        for field in ("Recipe ID","System Key"):
            ident=val(r[indices[field]])
            if ident:
                if (field,ident) in keys: raise ValueError("Ambiguous intake identity")
                keys[field,ident]=n
        for field in ("Orijinal Ad","Türkçe Ad"):
            key=normalize(r[indices[field]])
            if key: titles.setdefault(key,set()).add(n)
    pending=[];new_ids=set();new_titles=set()
    for row in rows:
        if len(row)!=43 or any(not isinstance(v,str) or len(v)>32767 or ILLEGAL_CHARACTERS_RE.search(v) for v in row):raise ValueError("Invalid row")
        identities=[(h,row[indices[h]]) for h in ("Recipe ID","System Key")]
        if any(not v for _,v in identities) or any(k in new_ids for k in identities):raise ValueError("Invalid published identity")
        names={normalize(row[indices[h]]) for h in ("Orijinal Ad","Türkçe Ad")};names.discard("")
        if not names or new_titles.intersection(names):raise ValueError("Duplicate published title")
        new_ids.update(identities);new_titles.update(names)
        matches={keys[k] for k in identities if k in keys}
        title_matches=set().union(*(titles.get(k,set()) for k in names))
        if matches:
            if len(matches)!=1 or len(matches|title_matches)!=1:raise ValueError("Conflicting intake identity")
            n=next(iter(matches))
            if any(val(ws.cell(n,indices[h]+1).value)!=v for h,v in identities):raise ValueError("Conflicting intake identity")
            continue
        if title_matches:raise ValueError("Unmatched existing intake title")
        pending.append(row)
    if check or not pending:return {"added":0,"existing":len(rows)-len(pending),"checked":True}
    with zipfile.ZipFile(io.BytesIO(original)) as src:
        book=ET.fromstring(src.read("xl/workbook.xml")); sr=rels(src,"xl/workbook.xml")
        sheet=next(x for x in book.findall(".//{"+MAIN+"}sheet") if x.get("name")==SHEET)
        part=sr[sheet.get("{"+REL+"}id")];xml=src.read(part).decode("utf-8")
        match=re.search(r'<((?:[\w.-]+:)?)sheetData\b[^>]*>(.*?)</\1sheetData>',xml,re.S)
        if not match:raise ValueError("Cannot locate intake sheet data")
        prefix=match[1];body=match[2];tag=prefix+"row"
        pattern=re.compile(r"<"+re.escape(tag)+r"\b[^>]*?(?:/>|>.*?</"+re.escape(tag)+r">)",re.S)
        for offset,row in enumerate(pending,1):
            n=last+offset
            found=None;before=None
            for m in pattern.finditer(body):
                start=m[0].split(">",1)[0];rn=re.search(r'\br="(\d+)"',start)
                if not rn:raise ValueError("Missing row identity")
                index=int(rn[1])
                if index==n:found=m;break
                if index>n:before=m;break
            if found and any(ws.cell(n,c).value is not None for c in range(1,ws.max_column+1)):raise ValueError("Would overwrite existing row")
            if found and any(ws.cell(n,c).has_style for c in range(44,ws.max_column+1)):raise ValueError("Unexpected styled extra cells")
            cells=[]
            for c,v in enumerate(row,1):
                cell=ws.cell(n,c);style=cell.style_id or (ws.cell(last,c).style_id if last>=4 else 0)
                attr=f' s="{style}"' if style else ""
                text=escape(v).replace("\r","&#13;")
                cells.append(f'<{prefix}c r="{get_column_letter(c)}{n}"{attr} t="inlineStr"><{prefix}is><{prefix}t xml:space="preserve">{text}</{prefix}t></{prefix}is></{prefix}c>')
            row_open=found[0].split(">",1)[0].rstrip("/") + ">" if found else f'<{tag} r="{n}" spans="1:43">'
            new=row_open+"".join(cells)+f"</{tag}>"
            if found:body=body[:found.start()]+new+body[found.end():]
            elif before:body=body[:before.start()]+new+body[before.start():]
            else:body+=new
        end=last+len(pending);xml=xml[:match.start(2)]+body+xml[match.end(2):]
        root=ET.fromstring(xml);dim=root.find("{"+MAIN+"}dimension")
        if dim is not None:
            ref=dim.get("ref");new=extend_ref(ref,end)
            if new!=ref:xml=ref_update(xml,"dimension",ref,new)
        else:raise ValueError("Missing intake dimension")
        af=root.find("{"+MAIN+"}autoFilter")
        if af is not None:
            ref=af.get("ref");new=extend_ref(ref,end,True)
            if new!=ref:xml=ref_update(xml,"autoFilter",ref,new)
        changes={part:xml.encode("utf-8")};sr=rels(src,part)
        for tp in root.findall(".//{"+MAIN+"}tablePart"):
            table_part=sr[tp.get("{"+REL+"}id")];tx=src.read(table_part).decode("utf-8");tr=ET.fromstring(tx)
            if tr.get("totalsRowCount","0")!="0" or tr.get("totalsRowShown","0") not in ("0","false"):raise ValueError("Intake table has totals")
            ref=tr.get("ref");new=extend_ref(ref,end,True)
            if new!=ref:
                tx=ref_update(tx,"table",ref,new)
                taf=tr.find("{"+MAIN+"}autoFilter")
                if taf is not None and taf.get("ref")==ref:tx=ref_update(tx,"autoFilter",ref,new)
                changes[table_part]=tx.encode("utf-8")
        fd,tmp=tempfile.mkstemp(prefix=".nili-master-",suffix=".xlsx",dir=master.parent);os.close(fd)
        try:
            with zipfile.ZipFile(tmp,"w") as out:
                for info in src.infolist():out.writestr(copy.copy(info),changes.get(info.filename,src.read(info.filename)))
            with zipfile.ZipFile(tmp) as out:
                assert out.namelist()==src.namelist() and out.testzip() is None
                for name in src.namelist():
                    if name not in changes and src.read(name)!=out.read(name):raise ValueError("Unrelated workbook part changed")
            result=load_workbook(tmp,data_only=False,keep_links=True);target=result[SHEET]
            for offset,row in enumerate(pending,1):
                if [val(target.cell(last+offset,c).value) for c in range(1,44)]!=row:raise ValueError("Written row failed verification")
            if hashlib.sha256(master.read_bytes()).hexdigest()!=digest:raise ValueError("Master changed during sync")
            backup.mkdir(parents=True,exist_ok=True,mode=0o700)
            backup_path=backup/(uuid.uuid4().hex+".xlsx")
            with backup_path.open("xb") as f:f.write(original);f.flush();os.fsync(f.fileno())
            os.chmod(backup_path,0o600);os.chmod(tmp,master.stat().st_mode&0o777)
            with open(tmp,"rb") as f:os.fsync(f.fileno())
            os.replace(tmp,master)
        finally:
            if os.path.exists(tmp):os.unlink(tmp)
    return {"added":len(pending),"existing":len(rows)-len(pending),"checked":True}
if __name__=="__main__":
    try:
        payload=json.load(sys.stdin)
        print(json.dumps(sync(sys.argv[1],sys.argv[2],payload["headers"],payload["rows"],"--check" in sys.argv)))
    except Exception as exc:
        print("EXCEL_SYNC_BLOCKED: "+type(exc).__name__,file=sys.stderr);sys.exit(1)
