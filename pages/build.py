"""Package the local archive for a static host without changing the source mirror."""
import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
DATA = ROOT / "data"


def write(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body, encoding="utf-8")


def build(output, base):
    # A fresh destination keeps the original archive usable by server.py.
    output.mkdir(parents=True, exist_ok=False)
    shutil.copytree(SITE, output, dirs_exist_ok=True)
    shutil.copytree(DATA, output / "data")
    shutil.copyfile(ROOT / "pages" / "snapshot.js", output / "js" / "snapshot.js")

    def text(path):
        return (SITE / path).read_text(encoding="utf-8")

    def assets(source):
        return re.sub(r"""(?P<sep>['"\x60(])/(?=(?:img|js|css|vendor|fonts)/)""",
                      lambda match: match["sep"] + base + "/", source)

    app = assets(text("js/app.js"))
    app = app.replace('href="/', 'href="' + base + '/')
    for expr in ["h", "href", "b.order ? `/order/${b.order}` : '/orders'"]:
        app = app.replace('href="${' + expr + '}"', 'href="${ChipsPages.path(' + expr + ')}"')
    app = app.replace("const p = location.pathname;", "const p = ChipsPages.routePath(location.pathname);")
    app = app.replace(r"location.pathname.replace(/\/$/, '') || '/'", "ChipsPages.routePath(location.pathname)")
    app = app.replace("history.pushState(null, '', url)", "history.pushState(null, '', ChipsPages.path(url))")
    app = app.replace("history.replaceState(null, '', '/orders'", "history.replaceState(null, '', ChipsPages.path('/orders')")
    app = app.replace("url.pathname.startsWith('/api')", "!url.pathname.startsWith(ChipsPages.base + '/')")
    app = re.sub(r"(?<!\w)fetch\((?=['\x60]/api/)", "ChipsPages.api(", app)
    write(output / "js/app.js", app)
    write(output / "js/icons.js", assets(text("js/icons.js")))
    write(output / "css/app.css", assets(text("css/app.css")))

    # MapLibre resolves URLs synchronously. Prefer cached tiles and retain the
    # local server's upstream fallback when the visitor pans outside the archive.
    maps = SITE / "maps"
    names = sorted(p.relative_to(maps).as_posix() for p in maps.rglob("*") if p.is_file())
    manifest = "const chipMapCache = new Set(" + json.dumps(names, separators=(",", ":")) + ");\n"
    maplib = assets(text("js/map.js"))
    start = maplib.index("        if (url.startsWith('https://tiles.openfreemap.org/'))")
    end = maplib.index("        return {url};", start)
    maplib = maplib[:start] + """        const ofm = 'https://tiles.openfreemap.org/';
        const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';
        let key;
        if (url.startsWith(ofm)) key = 'ofm/' + decodeURIComponent(url.slice(ofm.length));
        if (url.startsWith(esri)) key = 'esri/' + url.slice(esri.length) + '.jpg';
        if (key === 'ofm/planet') key = 'ofm/planet.json';
        if (key && chipMapCache.has(key)) return {url: new URL(ChipsPages.path('/maps/' + key), location.origin).href};
""" + maplib[end:]
    write(output / "js/map.js", manifest + maplib)
    ui = assets(text("js/ui.js")).replace('href="/', 'href="' + base + '/')
    tile = 'esri/${z}/${ty + j}/${tx + i}.jpg'
    ui = ui.replace('src="/maps/' + tile + '"', 'src="${chipMapCache.has(`' + tile + '`) ? ChipsPages.path(`/maps/' + tile + '`) : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty + j}/${tx + i}`}"')
    write(output / "js/ui.js", ui)

    html = assets(text("index.html")).replace("<head>", '<head>\n<script src="' + base + '/js/snapshot.js"></script>', 1)
    state = json.loads((DATA / "state.json").read_bytes())
    for office in state["offices"]:
        detail = json.loads((DATA / "office" / (office["id"] + ".json")).read_bytes())
        if detail["office"] != office:
            raise ValueError("Inconsistent office " + office["id"])
    if state != json.loads(html.split('window.__ST=', 1)[1].split(';</script>', 1)[0]):
        raise ValueError('Refresh the embedded state in site/index.html')
    data = output / 'data'
    ledger = ROOT / 'operations' / 'public.json'
    if ledger.is_file():
        subprocess.run(['node', str(ROOT / 'operations' / 'project.mjs'), str(data), str(ledger)], check=True)
        payload = (data / 'state.json').read_text('utf-8').replace('<', r'\u003c')
        start, tail = html.split('window.__ST=', 1)
        html = start + 'window.__ST=' + payload + ';</script>' + tail.split(';</script>', 1)[1]
    # Keep the initial UI atomic, including the route adapter. A stale CDN
    # copy of a script from an earlier Pages release cannot break startup.
    def embed_script(match):
        name = match[1]
        code = (output / "js" / name).read_text(encoding="utf-8")
        if "</script" in code.lower():
            raise ValueError("Unsafe closing tag in " + name)
        return f'<script data-base="{base}">\n{code}\n</script>'

    scripts = rf'<script src="{re.escape(base)}/js/([a-z-]+[.]js)(?:[?][^"]*)?"></script>'
    html, count = re.subn(scripts, embed_script, html)
    if count != 5:
        raise ValueError("Incomplete boot scripts")
    css = (output / "css/app.css").read_text(encoding="utf-8")
    html, count = re.subn(rf'<link rel="stylesheet" href="{re.escape(base)}/css/app[.]css[^"]*">',
                         lambda _: "<style>" + css + "</style>", html)
    if count != 1:
        raise ValueError("Missing stylesheet")
    write(output / "index.html", html)
    routes = ["orders", "offices", "money", "rules"]
    routes.extend("order/" + p.name for p in (data / "order").glob("*") if p.is_dir())
    for group in ("office", "box"):
        routes.extend(group + "/" + p.stem for p in (data / group).glob("*.json"))
    for route in routes:
        write(output / route / "index.html", html)
    write(output / "404.html", html)
    write(output / ".nojekyll", "")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--base", default="")
    args = parser.parse_args()
    base = args.base.rstrip("/")
    if base and not re.fullmatch(r"/[A-Za-z0-9._/-]+", base):
        parser.error("invalid Pages base path")
    build(args.output.resolve(), base)
