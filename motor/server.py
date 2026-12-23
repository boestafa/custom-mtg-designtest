"""Kleine lokale webserver voor de drie pagina's, met een gedeelde opslag zoals een Claude-artifact die heeft.

Alleen de standaardbibliotheek van Python. De gegevens staan als JSON in data/, geüploade afbeeldingen in data/assets/.
"""
import ipaddress
import json
import mimetypes
import queue
import re
import secrets
import signal
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

APPS = {"draftsim": "Draftsim", "powerlevels": "Powerlevels", "playtest": "Playtest"}
PATH_RE = re.compile(r"^[\w\-.~:@+]+(/[\w\-.~:@+]+)*$")
IMG = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif"}
MAX_DOC, MAX_FILE = 1 << 20, 32 << 20


class ApiError(Exception):
    pass


def merge(t, p):
    for k, v in p.items():
        if isinstance(v, dict) and isinstance(t.get(k), dict):
            merge(t[k], v)
        else:
            t[k] = v
    return t


class Store:
    """De documenten van een pagina: pad -> [inhoud, volgnummer]."""

    def __init__(self, path):
        self.path, self.lock, self.dirty = Path(path), threading.RLock(), False
        self.docs = {}
        self.n = 0
        self.clients = {}  # peer -> wachtrij
        self.presence = {}
        if self.path.exists():
            for k, v in json.loads(self.path.read_text(encoding="utf-8")).items():
                self.n += 1
                self.docs[k] = [v, self.n]

    def write(self, op, path, data):
        if not isinstance(path, str) or not PATH_RE.match(path) or path.count("/") % 2 == 0:
            raise ApiError("ongeldig pad")
        if op != "delete" and not isinstance(data, dict):
            raise ApiError("een document moet een object zijn")
        with self.lock:
            if op == "set":
                v = data
            elif op == "update":
                if path not in self.docs:
                    raise ApiError("document bestaat niet")
                v = merge(json.loads(json.dumps(self.docs[path][0])), data)
            elif op == "delete":
                v = None
            else:
                raise ApiError("onbekende bewerking")
            self.n += 1
            if v is None:
                self.docs.pop(path, None)
            else:
                self.docs[path] = [v, self.n]
            self.dirty = True
            self.send("doc", {"path": path, "v": v, "n": self.n})
            return {"v": v, "n": self.n}

    def send(self, event, data):
        msg = f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode()
        with self.lock:
            for q in self.clients.values():
                q.put(msg)

    def peers(self):
        with self.lock:
            now = int(time.time() * 1000)
            self.send("peers", [{"peer": p, "presence": self.presence.get(p, {}), "updatedAt": now} for p in self.clients])

    def save(self):
        with self.lock:
            if not self.dirty:
                return
            text = json.dumps({k: v[0] for k, v in self.docs.items()}, ensure_ascii=False, indent=1)
            self.dirty = False
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(text, encoding="utf-8")
        tmp.replace(self.path)


def own_address(host):
    """Is dit een kaal ip-adres? Een domeinnaam wijst op een andere website die zich als deze server voordoet."""
    try:
        return bool(ipaddress.ip_address(host))
    except ValueError:
        return False


def make_handler(root, proj, name, lan, code):
    build, data = proj / "build", proj / "data"
    stores = {a: Store(data / f"{a}.json") for a in APPS}
    shim = (root / "paginas" / "lokaal.js").read_bytes()

    class H(BaseHTTPRequestHandler):
        server_version = "MtgKit"

        def log_message(self, *a):
            pass

        def reply(self, code, body, ctype="application/json", cache=False):
            if not isinstance(body, bytes):
                body = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "max-age=300" if cache else "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def allowed(self):
            """Weer andere websites: alleen deze server zelf mag schrijven, en zonder --netwerk alleen deze computer."""
            host = (self.headers.get("Host") or "").lower()
            bare = host.rsplit(":", 1)[0]
            if bare not in ("localhost", "127.0.0.1") and not (lan and own_address(bare)):
                return False
            origin = self.headers.get("Origin")
            return not origin or urlsplit(origin).netloc.lower() == host

        def do_GET(self):
            if not self.allowed():
                return self.reply(403, {"code": "revoked"})
            url = urlsplit(self.path)
            parts = [p for p in unquote(url.path).split("/") if p]
            if not parts:
                links = "".join(f'<li><a href="/{a}/">{t}</a></li>' for a, t in APPS.items() if (build / a / "index.html").exists())
                safe = name.replace("&", "&amp;").replace("<", "&lt;")
                page = (f'<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
                        f'<title>{safe}</title><style>body{{font:18px/1.6 system-ui;max-width:36rem;margin:12vh auto;padding:0 20px;'
                        f'color-scheme:light dark}}li{{margin:.4em 0}}</style><h1>{safe}</h1><ul>{links}</ul>')
                return self.reply(200, page.encode(), "text/html; charset=utf-8")
            if parts[0] == "favicon.ico":
                return self.reply(204, b"")
            if parts[0] == "_lokaal.js":
                return self.reply(200, shim, "text/javascript; charset=utf-8")
            if parts[0] == "_ping":
                return self.reply(200, {"kit": code})
            if parts[0] == "_blob" and len(parts) == 2 and re.fullmatch(r"[0-9a-f]{32}", parts[1]):
                f = next(iter((data / "assets").glob(parts[1] + ".*")), None)
                return self.file(f) if f else self.reply(404, {})
            if parts[0] == "_api" and len(parts) == 3 and parts[1] in stores and parts[2] == "events":
                return self.events(stores[parts[1]], (parse_qs(url.query).get("peer") or [secrets.token_hex(8)])[0][:64])
            if parts[0] not in APPS:
                return self.reply(404, {})
            if len(parts) == 1 and not url.path.endswith("/"):
                self.send_response(301)
                self.send_header("Location", f"/{parts[0]}/")
                self.send_header("Content-Length", "0")
                return self.end_headers()
            base = (build / parts[0]).resolve()
            f = base.joinpath(*(parts[1:] or ["index.html"])).resolve()
            if not f.is_relative_to(base) or not f.is_file():
                return self.reply(404, {})
            if f.suffix == ".html":
                html = f.read_text(encoding="utf-8").replace("<head>", '<head><script src="/_lokaal.js"></script>', 1)
                return self.reply(200, html.encode(), "text/html; charset=utf-8")
            self.file(f)

        def file(self, f):
            ctype = {".webp": "image/webp", ".json": "application/json; charset=utf-8"}.get(f.suffix) \
                or mimetypes.guess_type(f.name)[0] or "application/octet-stream"
            self.reply(200, f.read_bytes(), ctype, cache=ctype.startswith("image/"))

        def events(self, st, peer):
            q = queue.Queue()
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with st.lock:
                init = json.dumps({"docs": st.docs, "n": st.n}, ensure_ascii=False)
                st.clients[peer] = q
            try:
                self.wfile.write(f"event: init\ndata: {init}\n\n".encode())
                self.wfile.flush()
                st.peers()
                while True:
                    try:
                        msg = q.get(timeout=10)
                    except queue.Empty:
                        msg = b": \n\n"
                    self.wfile.write(msg)
                    self.wfile.flush()
            except OSError:
                pass
            finally:
                with st.lock:
                    if st.clients.get(peer) is q:
                        del st.clients[peer]
                        st.presence.pop(peer, None)
                st.peers()

        def do_POST(self):
            size = int(self.headers.get("Content-Length") or 0)
            parts = [p for p in urlsplit(self.path).path.split("/") if p]
            upload = parts[2:] == ["assets"]
            if not self.allowed() or size > (MAX_FILE if upload else MAX_DOC):
                self.close_connection = True
                return self.reply(403, {"code": "invalid_argument", "message": "geweigerd of te groot"})
            body = self.rfile.read(size)
            if len(parts) != 3 or parts[0] != "_api" or parts[1] not in stores:
                return self.reply(404, {})
            st = stores[parts[1]]
            try:
                if upload:
                    ext = IMG.get((self.headers.get("Content-Type") or "").split(";")[0])
                    if not ext:
                        raise ApiError("alleen png, jpg, webp en gif")
                    i = secrets.token_hex(16)
                    (data / "assets").mkdir(parents=True, exist_ok=True)
                    (data / "assets" / f"{i}.{ext}").write_bytes(body)
                    return self.reply(200, {"id": i, "url": f"/_blob/{i}", "sizeBytes": size, "contentType": f"image/{ext}"})
                m = json.loads(body)
                if parts[2] == "assets-weg":
                    i = str(m.get("id"))
                    hit = list((data / "assets").glob(i + ".*")) if re.fullmatch(r"[0-9a-f]{32}", i) else []
                    for f in hit:
                        f.unlink()
                    return self.reply(200, {"deleted": bool(hit)})
                if parts[2] == "db":
                    return self.reply(200, st.write(m.get("op"), m.get("path"), m.get("data")))
                if parts[2] == "room":
                    if m.get("op") == "emit":
                        st.send("emit", {"topic": m.get("topic"), "data": m.get("data"), "peer": m.get("peer")})
                    else:
                        with st.lock:
                            if m.get("peer") in st.clients:
                                pr = {**st.presence.get(m["peer"], {}), **(m.get("patch") or {})}
                                st.presence[m["peer"]] = {k: v for k, v in pr.items() if v is not None}
                        st.peers()
                    return self.reply(200, {})
                self.reply(404, {})
            except (ApiError, ValueError, AttributeError) as e:
                self.reply(400, {"code": "invalid_argument", "message": str(e)})

    return H, stores


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))  # stuurt niets; vraagt alleen welk adres deze computer zou gebruiken
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def serve(root, proj, name, port, lan):
    code = secrets.token_hex(8)  # waaraan kit.py zijn eigen server herkent
    handler, stores = make_handler(root, proj, name, lan, code)
    srv = ThreadingHTTPServer(("0.0.0.0" if lan else "127.0.0.1", port), handler)
    srv.daemon_threads = True
    mark = proj / "data" / "server.json"
    mark.parent.mkdir(exist_ok=True)
    mark.write_text(json.dumps({"poort": port, "code": code}))
    stop = threading.Event()

    def saver():
        while not stop.wait(1):
            for s in stores.values():
                s.save()

    threading.Thread(target=saver, daemon=True).start()
    print(f"{name} draait op http://localhost:{port}/")
    if lan:
        print(f"Anderen op hetzelfde netwerk openen http://{lan_ip()}:{port}/ (iedereen op dat netwerk kan erbij)")
    print("Stoppen: Ctrl+C", flush=True)
    signal.signal(signal.SIGINT, signal.default_int_handler)
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        for s in stores.values():
            s.save()
        mark.unlink(missing_ok=True)
        srv.server_close()
