#!/usr/bin/env python3
"""Local logging reverse proxy for M0 evidence (not afterfold code).

Point Claude Code at it with ANTHROPIC_BASE_URL=http://127.0.0.1:<port>. Each request's
method, path and JSON body are appended to <log>; request and response HEADERS ARE NEVER
LOGGED (they carry credentials). Traffic is forwarded unchanged to https://api.anthropic.com
and the response is streamed back. Used to see the exact compaction request, and how hook
context reaches the model.

Usage: python3 -I api-tap.py <port> <log.jsonl>
"""
import http.client
import http.server
import json
import sys
import threading
import time

UPSTREAM = "api.anthropic.com"
PORT = int(sys.argv[1])
LOG = sys.argv[2]
lock = threading.Lock()
HOP = {"host", "content-length", "connection", "transfer-encoding", "accept-encoding", "keep-alive"}


class Tap(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def _read_body(self):
        if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
            data = b""
            while True:
                size = int(self.rfile.readline().strip() or b"0", 16)
                if size == 0:
                    self.rfile.readline()
                    return data
                data += self.rfile.read(size)
                self.rfile.readline()
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def _forward(self):
        body = self._read_body()
        rec = {"ts": time.time(), "method": self.command, "path": self.path}
        try:
            rec["body"] = json.loads(body) if body else None
        except ValueError:
            rec["body_text"] = body[:4000].decode("utf-8", "replace")
        with lock, open(LOG, "a") as f:
            f.write(json.dumps(rec) + "\n")

        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP}
        headers["Host"] = UPSTREAM
        headers["Accept-Encoding"] = "identity"
        conn = http.client.HTTPSConnection(UPSTREAM, timeout=900)
        conn.request(self.command, self.path, body=body or None, headers=headers)
        resp = conn.getresponse()
        self.send_response(resp.status)
        for k, v in resp.getheaders():
            if k.lower() not in HOP:
                self.send_header(k, v)
        self.send_header("Transfer-Encoding", "chunked")
        self.send_header("Connection", "close")
        self.end_headers()
        while True:
            chunk = resp.read1(65536)
            if not chunk:
                break
            self.wfile.write(b"%x\r\n%s\r\n" % (len(chunk), chunk))
            self.wfile.flush()
        self.wfile.write(b"0\r\n\r\n")
        self.wfile.flush()
        self.close_connection = True

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = _forward


if __name__ == "__main__":
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Tap)
    print(f"api-tap listening on 127.0.0.1:{PORT}, logging bodies to {LOG}", flush=True)
    srv.serve_forever()
