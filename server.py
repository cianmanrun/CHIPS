"""Rubber Duck public frontend archive. Run with Python 3.9+."""
import argparse
import json
import math
import mimetypes
import re
import socket
import webbrowser
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlsplit
from urllib.request import build_opener, ProxyHandler

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "site"
DATA = ROOT / "data"

def read(name):
    return json.loads((DATA / (name + ".json")).read_bytes())

ORDERS = read("orders-all")
TX = read("transactions-all")
ORDER_BASE = read("orders")
TX_BASE = read("transactions")

def num(value, default, highest):
    try:
        return max(1, min(int(value), highest))
    except (TypeError, ValueError):
        return default

def listing(rows, query, default):
    limit = num(query.get("limit"), default, 50)
    pages = max(1, math.ceil(len(rows) / limit))
    page = num(query.get("page"), 1, pages)
    return {"items": rows[(page-1)*limit:page*limit], "page": page, "pages": pages, "total": len(rows), "limit": limit}

def orders(query):
    office = query.get("office") or None
    status = query.get("status","all")
    sort = "old" if query.get("sort")=="old" else "new"
    rows = [r for r in ORDERS if not office or r["office"]==office]
    counts = dict.fromkeys(ORDER_BASE["counts"],0)
    counts["all"] = len(rows)
    for r in rows:
        counts[r["status"]] += 1
        counts["ducks"] += int(r["ducks"]>0)
    if status=="ducks": rows=[r for r in rows if r["ducks"]>0]
    elif status in counts and status!="all": rows=[r for r in rows if r["status"]==status]
    else: status="all"
    if sort=="old": rows=list(reversed(rows))
    sums={key:round(sum(r.get(key,0) or 0 for r in rows),2) for key in ORDER_BASE["sum"]}
    return {**ORDER_BASE, **listing(rows,query,20),"sum":sums,"counts":counts,"office":office,"status":status,"sort":sort}

class LocalServer(ThreadingHTTPServer):
    allow_reuse_address=False
    def server_bind(self):
        if hasattr(socket,"SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()

class Handler(BaseHTTPRequestHandler):
    def send_body(self,body,kind,status=200):
        self.send_response(status)
        self.send_header("Content-Type",kind)
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        if self.command!="HEAD":
            try: self.wfile.write(body)
            except (ConnectionError,OSError): pass

    def jsn(self,obj):
        self.send_body(json.dumps(obj,ensure_ascii=False).encode(),"application/json; charset=utf-8")

    def file(self,path,kind=None):
        if not path.is_file(): return self.missing()
        mime=kind or {".js":"text/javascript", ".pbf":"application/octet-stream"}.get(path.suffix) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        self.send_body(path.read_bytes(),mime)

    def missing(self):
        self.send_body(b'{"error":"not_found"}',"application/json",404)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        url=urlsplit(self.path)
        path=unquote(url.path).rstrip("/") or "/"
        if not re.fullmatch(r"/[a-zA-Z0-9_./ @+-]*",path) or ".." in path.split("/"):return self.missing()
        q={k:v[0] for k,v in parse_qs(url.query).items()}
        if path=="/api/orders":return self.jsn(orders(q))
        if path=="/api/transactions":
            kind=q.get("type","all")
            rows=TX if kind=="all" else [r for r in TX if r["type"]==kind]
            return self.jsn({**TX_BASE,**listing(rows,q,25),"type":kind})
        if path.startswith("/api/"):
            name=path[5:]
            if re.fullmatch(r"order/[0-9]+",name):
                first=DATA/name/"1.json"
                if not first.is_file():return self.missing()
                pages=json.loads(first.read_bytes())["claims"]["pages"]
                name += "/"+str(num(q.get("page"),1,max(1,pages)))
            elif not re.fullmatch(r"state|story|treasury|office/[a-z0-9-]+|box/[0-9]+",name):return self.missing()
            return self.file(DATA/(name+".json"),"application/json")
        if path=="/maps/ofm/planet":return self.file(SITE/"maps/ofm/planet.json","application/json")
        if path=="/maps/ofm/styles/positron":return self.file(SITE/path[1:],"application/json")
        if path.startswith("/maps/"):
            local=SITE/path[1:]
            if local.is_file():return self.file(local)
            upstream=None
            if re.fullmatch(r"/maps/esri/\d+/\d+/\d+\.jpg",path):
                upstream="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/"+path[11:-4]
            if path.startswith("/maps/ofm/"):upstream="https://tiles.openfreemap.org/"+quote(path[10:],safe="/@,-")
            if upstream:
                self.send_response(302);self.send_header("Location",upstream);self.end_headers();return
            return self.missing()
        if path in ("/","/orders","/offices","/rules","/money") or re.fullmatch(r"/(?:order/\d+|box/\d+|office/[a-z0-9-]+)",path):
            return self.file(SITE/"index.html","text/html; charset=utf-8")
        return self.file(SITE/path.lstrip("/"))

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int,default=8746)
    parser.add_argument("--open",action="store_true")
    args=parser.parse_args()
    local=f"http://127.0.0.1:{args.port}/"
    try: server=LocalServer(("127.0.0.1",args.port),Handler)
    except OSError:
        if args.open:
            try:
                check=build_opener(ProxyHandler({})).open(local+"api/state",timeout=2)
                if json.load(check)["coin"]==read("state")["coin"]:
                    webbrowser.open(local);raise SystemExit(0)
            except (OSError,ValueError,KeyError): pass
        raise
    if args.open:webbrowser.open(local)
    print(local,flush=True)
    server.serve_forever()

