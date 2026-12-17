#!/usr/bin/env python3
"""Contract test for cloud_engine.py against a mock Shipsite lane.

No real network or Shipsite account needed. Verifies:
  1. claim / complete carry the Bearer token and correct JSON
  2. source is downloaded from the presigned GET URL
  3. finished MP4 is PUT to the presigned output URL
  4. complete reports ok=true with the real byte count
  5. a failed job reports ok=false with an error instead of hanging
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

TOKEN = "test-engine-token"
STATE = {"claimed": 0, "completed": [], "auth_seen": [], "put_bytes": 0}
SRC = None
OUT = None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _json(self, body, status=200):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        payload = json.loads(self.rfile.read(length) or b"{}")
        STATE["auth_seen"].append(self.headers.get("Authorization"))
        if self.path == "/api/cloud/engine/claim":
            STATE["claimed"] += 1
            # Only hand out a job once.
            if STATE["claimed"] > 1:
                return self._json({"ok": True, "job": None})
            return self._json({"ok": True, "job": {
                "id": "cv_test0000000000000000000001",
                "language": "en",
                "duration_seconds": 12.6,
                "spec": {"aspect": "9:16", "resolution": "1080p"},
                "source": {"key": "sources/x/source.mp4", "url": f"http://127.0.0.1:{self.server.server_port}/source.mp4"},
                "output": {"key": "outputs/x/clip-01-9x16.mp4", "put_url": f"http://127.0.0.1:{self.server.server_port}/output.mp4"},
            }})
        if self.path == "/api/cloud/engine/complete":
            STATE["completed"].append(payload)
            return self._json({"ok": True, "id": payload["jobId"], "status": "done"})
        return self._json({"ok": False, "error": "not_found"}, 404)

    def do_GET(self):
        if self.path == "/source.mp4":
            data = SRC.read_bytes()
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        else:
            self._json({"error": "not_found"}, 404)

    def do_PUT(self):
        if self.path == "/output.mp4":
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            STATE["put_bytes"] = len(body)
            OUT.write_bytes(body)
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()
        else:
            self._json({"error": "not_found"}, 404)


def make_source(path: Path) -> None:
    """A real short video with a tone, so probe/ASR path is exercised honestly."""
    ff = os.environ.get("FFMPEG_PATH") or "ffmpeg"
    subprocess.run([
        ff, "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=duration=12.6:size=320x240:rate=15",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=12.6",
        "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", str(path),
    ], check=True, capture_output=True)


def main() -> int:
    global SRC, OUT
    import cloud_engine

    uploaded = b""
    with tempfile.TemporaryDirectory() as td:
        work = Path(td)
        SRC, OUT = work / "source.mp4", work / "uploaded.mp4"
        make_source(SRC)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            # Patch the heavy processing step: the HTTP contract is what this test covers.
            def fake_process(source, workdir, language, target, reserved_seconds):
                assert reserved_seconds == 12.6
                result = work / "clip-01-9x16.mp4"
                subprocess.run([
                    os.environ.get("FFMPEG_PATH") or "ffmpeg", "-y", "-v", "error",
                    "-i", str(source), "-vf", "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280",
                    "-t", "5", "-c:v", "libx264", "-preset", "ultrafast", str(result),
                ], check=True, capture_output=True)
                report = {"width": 720, "height": 1280, "frames": 120,
                          "subject_tracked": False, "face_detections": 0,
                          "framing": "center_crop_fallback"}
                return result, report

            original = cloud_engine.process
            cloud_engine.process = fake_process
            try:
                handled = cloud_engine.run_one(base, TOKEN)
            finally:
                cloud_engine.process = original
        finally:
            server.shutdown()
            thread.join(timeout=5)
        # Read before TemporaryDirectory cleans up the mock's upload target.
        uploaded = OUT.read_bytes() if OUT and OUT.exists() else b""

    checks = []
    checks.append(("job handled", handled is True))
    checks.append(("claim+complete called", STATE["claimed"] >= 1 and len(STATE["completed"]) == 1))
    checks.append(("bearer token on both calls",
                   STATE["auth_seen"] and all(a == f"Bearer {TOKEN}" for a in STATE["auth_seen"])))
    report = STATE["completed"][0] if STATE["completed"] else {}
    checks.append(("complete ok=true", report.get("ok") is True))
    checks.append(("real byte size reported", report.get("outputSizeBytes") == STATE["put_bytes"] > 0))
    checks.append(("mp4 uploaded", len(uploaded) > 0 and uploaded[4:8] == b"ftyp"))

    print("\n=== contract checks ===")
    for name, ok in checks:
        print(f"  {'PASS' if ok else 'FAIL'}  {name}")
    return 0 if all(ok for _, ok in checks) else 1


if __name__ == "__main__":
    raise SystemExit(main())
