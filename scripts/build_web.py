"""Build the static offline-capable application. All paths are repository relative."""
from pathlib import Path
from hashlib import sha256
import argparse, base64, json, os, runpy, shutil, subprocess
from web_profiles import build as profiles, DATA, ROOT

SITE=ROOT/"build/site"
WEB=ROOT/"web"

def compiler():
    base=Path(os.environ.get('WASI_SDK_PATH',ROOT/'.cache/wasi-sdk-35.0-x86_64-windows'))
    return base/'bin'/('clang++.exe' if os.name=='nt' else 'clang++')

def compile_cpu():
    subprocess.run([str(compiler()),'-std=c++17','-O3','-ffp-contract=off','-fno-exceptions',
        '-fno-rtti','-mexec-model=reactor',str(WEB/'cpu/film.cpp'),
        '-Wl,--export=tile,--export=sites,--export=malloc,--export=free,--strip-all,--max-memory=805306368',
        '-o',str(SITE/'film.wasm')],check=True)

def copy(src,name):
    dest=SITE/name
    dest.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(src,dest)

def main():
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--fast',action='store_true',help='Keep the previous WASM and film tables for local UI iteration')
    opts=args.parse_args()
    SITE.mkdir(parents=True,exist_ok=True)
    if not opts.fast:
        compile_cpu()
        (SITE/'optics').mkdir(exist_ok=True)
        subprocess.run([str(compiler()),'-std=c++17','-O3','-ffp-contract=off','-fno-exceptions',
            '-fno-rtti','-mexec-model=reactor',str(WEB/'optics/lens.cpp'),
            '-Wl,--export=lens,--export=malloc,--export=free,--strip-all,--max-memory=805306368',
            '-o',str(SITE/'optics/lens.wasm')],check=True)
        runpy.run_path(str(WEB/'raw/build.py'))['build'](SITE,compiler())
        profiles(SITE)
    for p in WEB.rglob('*'):
        rel=p.relative_to(WEB)
        if 'tests' in rel.parts or p.suffix not in {'.js','.html','.css','.webmanifest','.wgsl','.svg','.woff2'}:
            continue
        copy(p,rel)
    copy(DATA/'mark.svg','mark.svg')
    runpy.run_path(str(ROOT/'scripts/browser_studio.py'))['build'](SITE)
    runpy.run_path(str(WEB/'motion/build.py'))['build'](SITE,compiler())
    copy(DATA/'demos/Hansaplatz.jpg','demos/night.jpg')
    copy(DATA/'demos/Urban Street 02.jpg','demos/day.jpg')
    for name in ('motion-source', 'motion-cinema-source'):
        copy(ROOT/'docs/gallery/tutorials'/f'{name}.mp4', f'demos/{name}.mp4')
        copy(WEB/'demos'/f'{name}.jpg', f'demos/{name}.jpg')
    copy(ROOT/'LICENSE','licences/GPL-3.0.txt')
    copy(WEB/'WASM-NOTICES.txt','licences/WASM-NOTICES.txt')
    for item in ['licenses/SpectralFilmLUT.txt','licenses/SPEKTRAFILM_LICENSE.txt','licenses/U2Net.txt','profiles/CHANGELOG.txt',
                 'profiles/STOCKS_CHANGELOG.txt','enlarger/NOTICE.txt']:
        copy(DATA/item,'licences/'+Path(item).name)
    copy(ROOT/'docs/STOCKS.md','licences/STOCKS.txt')
    ref=os.environ.get("GITHUB_SHA","main")
    ui=SITE/'ui/app.js'
    if ui.exists():
        ui.write_text(ui.read_text(encoding="utf-8").replace("__RELEASE_REF__",ref),encoding="utf-8",newline="\n")
    if (SITE/'sw.js').is_file():
        # Include hash-named profiles only on demand. The app shell is atomic.
        items={p.relative_to(SITE).as_posix():sha256(p.read_bytes()).hexdigest()
               for p in sorted(SITE.rglob('*')) if p.is_file() and p.name!='sw.js'
               and p.suffix not in {'.gz'}}
        sw=SITE/'sw.js'
        body=sw.read_text(encoding='utf8')
        digest=sha256((body+json.dumps(items)).encode()).hexdigest()[:16]
        # Stamp the document before calculating its final subresource integrity.
        index=SITE/'index.html'
        index.write_text(index.read_text(encoding='utf8').replace('__REVISION__',digest),encoding='utf8',newline='\n')
        items['index.html']=sha256(index.read_bytes()).hexdigest()
        integrity={key:'sha256-'+base64.b64encode(bytes.fromhex(value)).decode() for key,value in items.items()}
        sw.write_text(body.replace('__REVISION__',digest).replace('/* SHELL */ {}',json.dumps(integrity)),
                      encoding='utf8',newline='\n')
    print('Built',SITE,'with',len(list(SITE.rglob('*'))),'entries')

if __name__=='__main__':
    main()
