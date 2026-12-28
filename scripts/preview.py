"""Serve out/ on loopback with the global Pages headers used by this preview."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

rule, *lines = Path("out/_headers").read_text().splitlines()
assert rule == "/*" and all(line.startswith("  ") for line in lines)
headers = [line.strip().split(": ", 1) for line in lines]


class PreviewHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        for key, value in headers:
            self.send_header(key, value)
        super().end_headers()


class PreviewServer(ThreadingHTTPServer):
    # Parallel browser contexts request many JS chunks at once.
    request_queue_size = 128


with PreviewServer(("127.0.0.1", 4173), partial(PreviewHandler, directory="out")) as server:
    server.serve_forever()
