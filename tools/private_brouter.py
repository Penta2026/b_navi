"""Dedicated B_Navi loopback engine. Python 3.11+, Java 17+. No public route fallback."""
import argparse
import hashlib
import http.client
import json
from pathlib import Path
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
RELEASE = "v1.7.10"
ZIP_URL = "https://github.com/abrensch/brouter/releases/download/v1.7.10/brouter-1.7.10.zip"
ZIP_SHA = "023fec3ba997758e8cd7ab9e1bae52e962af3f00b57683e3de86b84ffad01532"
RD5_ROOT = "https://brouter.de/brouter/segments4/"
HOST = "127.0.0.1"
WEB_PORT, ENGINE_PORT = 8765, 17777
MAX_RESPONSE = 32 * 1024 * 1024
TILE = re.compile(r"^[EW]\d{1,3}_[NS]\d{1,2}\.rd5$")

def download(url, dest, sha=None):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file():
        if not sha:
            return
        with dest.open("rb") as inp:
            if hashlib.file_digest(inp, "sha256").hexdigest() == sha:
                return
        raise RuntimeError("Existing archive checksum mismatch: " + str(dest))
    print("Download:", url, flush=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "B_Navi-private-engine/1"})
        with urllib.request.urlopen(req, timeout=90) as src, tmp.open("wb") as out:
            expected = src.headers.get("Content-Length")
            shutil.copyfileobj(src, out)
        if expected is not None and tmp.stat().st_size != int(expected):
            raise RuntimeError("Incomplete download")
        if not tmp.stat().st_size:
            raise RuntimeError("Empty download")
        if sha:
            with tmp.open("rb") as inp:
                if hashlib.file_digest(inp, "sha256").hexdigest() != sha:
                    raise RuntimeError("Release checksum mismatch")
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)

def prepare(data, tiles):
    archive = data / "brouter-1.7.10.zip"
    install = data / "engine-1.7.10"
    download(ZIP_URL, archive, ZIP_SHA)
    if not (install / ".complete").exists():
        if install.exists():
            shutil.rmtree(install)
        install.mkdir(parents=True)
        with zipfile.ZipFile(archive) as z:
            for info in z.infolist():
                target = (install / info.filename).resolve()
                if not target.is_relative_to(install.resolve()):
                    raise RuntimeError("Unexpected archive path")
            z.extractall(install)
        (install / ".complete").touch()
    jars = list(install.rglob("brouter.jar"))
    if not jars:
        jars = list(install.rglob("*-all.jar"))
    profiles = [p.parent for p in install.rglob("lookups.dat") if p.parent.name == "profiles2"]
    if len(jars) != 1 or len(profiles) != 1:
        raise RuntimeError("Unexpected BRouter archive layout; jar/profiles2 not unique")
    segments = data / "segments4"
    segments.mkdir(exist_ok=True)
    for tile in tiles:
        if not TILE.fullmatch(tile):
            raise ValueError("Invalid RD5 filename: " + tile)
        download(RD5_ROOT + tile, segments / tile)
    return jars[0], profiles[0], segments

def tcp_ready(port):
    try:
        with socket.create_connection((HOST, port), timeout=1):
            return True
    except OSError:
        return False

class Gateway(SimpleHTTPRequestHandler):
    """Only static app assets and two known BRouter HTTP endpoints."""
    server_version = "BNaviPrivate/1"
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)
    def log_message(self, fmt, *args):
        # Do not log coordinates/profile bodies. Engine logs remain local.
        pass
    def allowed(self):
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        return (host in {f"127.0.0.1:{WEB_PORT}", f"localhost:{WEB_PORT}"}
                and (origin is None or origin == "http://" + host)
                and self.headers.get("Sec-Fetch-Site") != "cross-site"
                and self.path.startswith("/") and not self.path.startswith("//"))
    def send_bytes(self, status, data, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass
    def fail(self, status, message):
        self.send_bytes(status, message.encode("utf-8"), "text/plain; charset=utf-8")
    def do_GET(self):
        if not self.allowed():
            return self.fail(403, "Local origin only")
        u = urllib.parse.urlsplit(self.path)
        if u.path == "/engine-health":
            # A TCP health probe creates a Java worker and can kill the
            # active routing thread at maxthreads=1. Never probe during routing.
            ready = self.server.engine.poll() is None
            n = len(list(self.server.segments.glob("*.rd5")))
            return self.send_bytes(200 if ready and n else 503,
                json.dumps({"ready": bool(ready and n), "segments": n, "engine": RELEASE,
                            "scope": "process-and-data-present"}).encode(), "application/json")
        if u.path == "/brouter":
            return self.proxy("GET")
        if u.path.startswith("/brouter/"):
            return self.fail(404, "Unknown endpoint")
        return self.static(u.path)
    def do_HEAD(self):
        if not self.allowed():
            return self.fail(403, "Local origin only")
        return self.static(urllib.parse.urlsplit(self.path).path, head=True)
    def static(self, path, head=False):
        decoded = urllib.parse.unquote(path)
        p = (ROOT / decoded.lstrip("/")).resolve()
        if not p.is_relative_to(ROOT):
            return self.fail(403, "Invalid path")
        rel = p.relative_to(ROOT)
        if not rel.parts:
            p = ROOT / "index.html"
            self.path = "/index.html"
        elif (len(rel.parts) == 1 and p.suffix in {".js", ".mjs", ".html", ".css", ".png", ".svg", ".webmanifest"}) or (
                rel.parts[0] in {"profiles", "data"} and p.suffix in {".brf", ".json"}):
            pass
        else:
            return self.fail(404, "Not an app asset")
        if not p.is_file():
            return self.fail(404, "Asset not found")
        return super().do_HEAD() if head else super().do_GET()
    def do_POST(self):
        if not self.allowed():
            return self.fail(403, "Local origin only")
        if self.path != "/brouter/profile":
            return self.fail(404, "Unknown endpoint")
        try:
            n = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.fail(400, "Invalid length")
        if not 0 < n <= 256 * 1024:
            return self.fail(413, "Profile size invalid")
        body = self.rfile.read(n)
        return self.proxy("POST", body)
    def proxy(self, method, body=None):
        if self.server.engine.poll() is not None:
            return self.fail(503, "Dedicated engine stopped; restart the local server")
        # Serial service: no competition among Java routing threads.
        # Permit the next serial request to wait for the previous worker cleanup.
        if not self.server.route_lock.acquire(timeout=2):
            return self.fail(503, "Dedicated engine busy; wait for the active request")
        conn = http.client.HTTPConnection(HOST, ENGINE_PORT, timeout=340)
        try:
            conn.request(method, self.path, body=body, headers={"Content-Type": "text/plain"} if body is not None else {})
            r = conn.getresponse()
            data = r.read(MAX_RESPONSE + 1)
            if len(data) > MAX_RESPONSE:
                return self.fail(502, "Dedicated response too large")
            self.send_bytes(r.status, data, r.getheader("Content-Type", "application/json"))
        except (OSError, http.client.HTTPException):
            self.fail(502, "Dedicated engine unavailable or timed out; see local engine log")
        finally:
            conn.close()
            # Give the Java worker time to leave its single-thread queue.
            time.sleep(0.15)
            self.server.route_lock.release()

def main():
    if not hasattr(hashlib, "file_digest"):
        raise SystemExit("Python 3.11 or later is required")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", type=Path, default=Path.home() / ".bnavi-engine")
    ap.add_argument("--tile", action="append", help="RD5 file; repeat for extra coverage")
    ap.add_argument("--heap-mb", type=int, default=2048)
    ap.add_argument("--prepare-only", action="store_true")
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    if args.heap_mb < 1024 or args.heap_mb > 16384:
        ap.error("--heap-mb must be 1024..16384")
    if not shutil.which("java") and not args.prepare_only:
        ap.error("Java 17+ is required on PATH")
    data = args.data_dir.resolve()
    if data.is_relative_to(ROOT):
        ap.error("Engine data directory must be outside the web app checkout")
    data.mkdir(parents=True, exist_ok=True)
    jar, profiles, segments = prepare(data, args.tile or ["E130_N30.rd5"])
    if args.prepare_only:
        print("Engine files prepared.", flush=True)
        return
    if tcp_ready(ENGINE_PORT) or tcp_ready(WEB_PORT):
        ap.error("Port 17777 or 8765 already in use; stop that process first")
    # Upstream customProfileDir is relative to profileDir.
    (profiles / "customprofiles").mkdir(exist_ok=True)
    cmd = ["java", "-Xmx" + str(args.heap_mb) + "m", "-Xms128m",
           "-DmemoryClass=" + str(args.heap_mb // 2), "-DmaxRunningTime=300",
           "-DuseRFCMimeType=false", "-cp", str(jar), "btools.server.RouteServer",
           str(segments), str(profiles), "customprofiles", str(ENGINE_PORT), "1", HOST]
    with (data / "engine.log").open("ab") as log:
        proc = subprocess.Popen(cmd, cwd=data, stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(60):
                if proc.poll() is not None:
                    raise RuntimeError("Java stopped; see " + str(data / "engine.log"))
                if tcp_ready(ENGINE_PORT):
                    time.sleep(0.5)  # allow the startup probe worker to exit
                    break
                time.sleep(0.5)
            else:
                raise RuntimeError("Dedicated engine did not start")
            with ThreadingHTTPServer((HOST, WEB_PORT), Gateway) as srv:
                srv.engine, srv.segments, srv.route_lock = proc, segments, threading.Lock()
                print("B_Navi private engine:", f"http://{HOST}:{WEB_PORT}/", flush=True)
                if not args.no_browser:
                    webbrowser.open(f"http://{HOST}:{WEB_PORT}/")
                srv.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()

if __name__ == "__main__":
    main()
