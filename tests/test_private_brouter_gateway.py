import importlib.util
from pathlib import Path
import threading
import unittest
from unittest.mock import patch
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import tempfile

spec = importlib.util.spec_from_file_location("private_brouter", Path(__file__).resolve().parents[1] / "tools/private_brouter.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class FakeEngine(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        self.server.calls.append(("GET", self.path))
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"ok":true}')
    def do_POST(self):
        self.server.calls.append(("POST", self.path, self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"profileid":"custom_test"}')

class Proc:
    def poll(self):
        return None

class GatewayTest(unittest.TestCase):
    def setUp(self):
        self.engine = ThreadingHTTPServer(("127.0.0.1", 0), FakeEngine)
        self.engine.calls = []
        self.web = ThreadingHTTPServer(("127.0.0.1", 0), m.Gateway)
        self.tmp = tempfile.TemporaryDirectory()
        self.web.segments = Path(self.tmp.name)
        (self.web.segments / "E130_N30.rd5").touch()
        self.web.engine = Proc()
        self.web.route_lock = threading.Lock()
        self.patch = patch.multiple(m, ENGINE_PORT=self.engine.server_port, WEB_PORT=self.web.server_port)
        self.patch.start()
        for server in (self.engine, self.web):
            threading.Thread(target=server.serve_forever, daemon=True).start()
    def tearDown(self):
        for server in (self.web, self.engine):
            server.shutdown()
            server.server_close()
        self.patch.stop()
        self.tmp.cleanup()
    def req(self, path, method="GET", body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.web.server_port, timeout=5)
        try:
            c.request(method, path, body, headers or {})
            r = c.getresponse()
            return r.status, r.read(), dict(r.getheaders())
        finally:
            c.close()
    def test_profile_and_route_forward_exactly(self):
        self.assertEqual(self.req("/brouter/profile", "POST", b"---context:way")[0], 200)
        st, raw, headers = self.req("/brouter?lonlats=132.4,34.4%7C130.9,33.9&profile=custom_test")
        self.assertEqual(st, 200)
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(self.engine.calls[0], ("POST", "/brouter/profile", b"---context:way"))
        self.assertEqual(len(self.engine.calls), 2)
    def test_health_does_not_create_java_worker(self):
        with patch.object(m, "tcp_ready", side_effect=AssertionError("health must not probe Java")):
            st, raw, _ = self.req("/engine-health")
        self.assertEqual(st, 200)
        self.assertTrue(json.loads(raw)["ready"])
        self.assertEqual(self.engine.calls, [])
    def test_busy_origin_and_file_guard(self):
        self.web.route_lock.acquire()
        try:
            self.assertEqual(self.req("/brouter?profile=x")[0], 503)
        finally:
            self.web.route_lock.release()
        self.assertEqual(self.req("/brouter/profile", "POST", b"x", {"Origin":"https://evil.invalid"})[0], 403)
        self.assertEqual(self.req("/.git/config")[0], 404)
        self.assertEqual(self.req("/tools/private_brouter.py")[0], 404)
        self.assertEqual(self.req("/")[0], 200)
        self.assertEqual(self.engine.calls, [])
