"""Render the actual CHIPS UI offline into each Pages route before publishing."""
import argparse
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright


def render(folder, base):
    origin = "https://chips.invalid"
    prefix = base.rstrip("/") + "/"
    files = sorted(folder.rglob("index.html"))

    def serve(route):
        req = route.request
        url = urlsplit(req.url)
        path = unquote(url.path)
        if url.netloc != "chips.invalid" or not path.startswith(prefix):
            return route.abort()
        file = (folder / path[len(prefix):]).resolve()
        if file.is_dir():
            file = file / "index.html"
        # Only project HTML and JSON are needed to build the static view.
        if not file.is_relative_to(folder) or file.suffix not in (".html", ".json"):
            return route.abort()
        if not file.is_file():
            raise RuntimeError("Missing " + str(file))
        route.fulfill(path=file, content_type=("application/json" if file.suffix == ".json"
                                              else "text/html; charset=utf-8"))

    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome")
        page = chrome.new_page()
        page.set_default_timeout(10000)
        page.route("**/*", serve)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for file in files:
            source = file.read_text("utf-8")
            url = origin + prefix + file.relative_to(folder).as_posix()
            page.goto(url, wait_until="domcontentloaded")
            if errors:
                raise RuntimeError((file, errors))
            page.wait_for_function("""() => {
              if (!document.querySelector('#view .page')) return false;
              return ['olist','obox','txlist','flow','ord','bx','ogrid'].every(id => {
                const el = document.getElementById(id);
                return !el || el.children.length;
              });
            }""")
            html = page.evaluate("""() => {
              const shell = document.querySelector('.shell').cloneNode(true);
              shell.querySelectorAll('.mapbox').forEach(el => el.replaceChildren());
              return shell.outerHTML + document.querySelector('#tabs').outerHTML;
            }""")
            if errors or 'id="view"' not in html or 'data-nav="/rules"' not in html or "<script" in html.lower():
                raise RuntimeError((file, errors))
            before, rest = source.split('<div class="shell">', 1)
            after = rest.split('<nav class="tabs-m" id="tabs"></nav>', 1)[1]
            fallback = '<noscript><style>.mapbox,.txtabs,.txpages{display:none!important}</style></noscript>'
            file.write_text(before + fallback + html + after, encoding="utf-8")
        chrome.close()
    print("Verified and rendered", len(files), "routes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--base", default="")
    args = parser.parse_args()
    render(args.folder.resolve(), args.base)
