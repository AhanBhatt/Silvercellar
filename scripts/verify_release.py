"""Read-only cross-check of a packaged release. Run at its source commit."""
import argparse
from pathlib import Path
from zipfile import ZipFile
import hashlib
import json
import os
import re
import subprocess

REPO="AhanBhatt/Silvercellar"
ROOT=Path(__file__).resolve().parent.parent
RELEASE=ROOT/"release"
TAG="v2.2.0"
NAME="Silvercellar-"+TAG[1:]


def check(ok,message):
    if not ok: raise RuntimeError(message)


def run(*args):
    return subprocess.check_output(args,cwd=ROOT).decode("utf-8").strip()


def api(part):
    return json.loads(run(os.getenv("SILVERCELLAR_GH","gh"),"api",f"repos/{REPO}"+part))


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def archive(path,rev):
    with ZipFile(path) as z:
        check(z.testzip() is None, f"Archive CRC failure in {path}")
        entries={k.replace('\\','/') for k in z.namelist() if not k.endswith('/')}
        check(all('..' not in k.split('/') and not k.startswith('/') for k in entries),path)
        if path.name==NAME+"-Source.zip":
            check(z.comment.decode()==rev,"Wrong source revision")
            tree=set(run("git","ls-tree","-r","--name-only",rev).splitlines())
            check(entries=={NAME+'/'+p for p in tree},"Source inventory mismatch")
        if path.name==NAME+"-Gallery.zip":
            tree=set(run("git","ls-tree","-r","--name-only",rev+":docs/gallery").splitlines())
            check(entries=={"Silvercellar Gallery/"+p for p in tree},"Gallery inventory mismatch")
        if path.name==NAME+"-Integrations.zip":
            with ZipFile(RELEASE/(NAME+"-Portable-x64.zip")) as portable:
                included={k.removeprefix('Silvercellar/') for k in portable.namelist()
                          if k.startswith(('Silvercellar/integrations/','Silvercellar/Silvercellar.ofx.bundle/',
                                           'Silvercellar/Install-OFX.ps1')) and not k.endswith('/')}
                check(entries==included and len(entries)>5,"Integration file inventory")
                for key in z.namelist():
                    if key.endswith('/'): continue
                    data=portable.read('Silvercellar/'+key.replace('\\','/'))
                    check(z.read(key)==data,"Different integration bytes in "+key)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--remote",choices=["draft","published"])
    args=parser.parse_args()
    rev=run("git","rev-parse","HEAD")
    check(not run("git","status","--porcelain"),"Release checkout has changes")
    manifest=RELEASE/"SHA256SUMS.txt"
    lines=manifest.read_text(encoding="ascii").splitlines()
    sums=dict()
    for line in lines:
        match=re.fullmatch(r"([0-9a-f]{64})  ([a-zA-Z0-9.-]+)",line)
        check(match,"Malformed checksum line")
        sums[match[2]]=match[1]
    expected={NAME+'-'+x for x in ['Gallery.zip','Integrations.zip','Setup-x64.exe',
              'Source.zip','Portable-x64.zip','ThirdPartySources.zip','Validation.md']}
    check(set(sums)==expected and len(lines)==len(expected),"Release asset list")
    sums[manifest.name]=digest(manifest)
    for filename,sha in sums.items():
        path=RELEASE/filename
        check(digest(path)==sha,"Digest mismatch for "+filename)
        if path.suffix=='.zip':archive(path,rev)
        print("Checked",filename,flush=True)
    guide=(ROOT/"docs/STRATA_QA.md").read_text(encoding="utf-8-sig")
    for suffix in ("Setup-x64.exe","Portable-x64.zip","ThirdPartySources.zip"):
        key=NAME+"-"+suffix
        check(sums[key] in guide,"Missing current QA digest for "+key)
    for record in ("installed","portable"):
        results=json.loads((ROOT/"docs"/("strata-"+record+".json")).read_text(encoding="utf-8-sig"))
        check(results["passed"] and results["reopened"] and results["strata_sites"]>0,record)
        check(results["native_grid"] and "1:1" in results["strata_views"],record)
        check(results["additional"]["stocks"]==53 and results["additional"]["frames"]==3,record)
    print("Current installer, portable and microscope evidence matches")
    if not args.remote: return
    meta=api("")
    check(not meta["private"] and meta["id"]==1502701079 and meta["full_name"]==REPO,"Wrong repository")
    releases=api("/releases?per_page=100")
    check(any(r['tag_name']=='v1.0.0' and not r['draft'] for r in releases),"Missing original release")
    check(any(r["tag_name"]=="v2.0.0" and not r["draft"] for r in releases),"Missing version 2")
    check(any(r["tag_name"]=="v2.1.1" and not r["draft"] for r in releases),"Missing previous Strata release")
    check(any(r["tag_name"]=="v2.1.0" and not r["draft"] for r in releases),"Missing first Strata release")
    item,=[r for r in releases if r["tag_name"]==TAG]
    check(item["draft"]==(args.remote=="draft") and not item["prerelease"],"Publication state")
    check(len(item["assets"])==len(sums),"Remote asset count")
    check({asset["name"] for asset in item["assets"]}==set(sums),"Remote asset names")
    for asset in item["assets"]:
        key=asset["name"]
        check(asset["state"]=="uploaded" and asset["size"]==(RELEASE/key).stat().st_size,key)
        check(asset.get("digest")=="sha256:"+sums[key],"GitHub digest mismatch for "+key)
    if args.remote=="published":
        check(api("/commits/"+TAG)["sha"]==rev,"Release tag differs from source")
        check(api("/releases/latest")["id"]==item["id"],"Latest release differs")
    print(REPO,"public",args.remote,rev,len(sums),"matching digests")


if __name__=="__main__":
    main()
