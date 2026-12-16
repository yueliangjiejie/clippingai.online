#!/usr/bin/env python3
"""Check direct HTTPS import limits and the clip job handoff without network access."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from link_import import direct_media_url, download_direct_media
from media_tools import FFMPEG


def main():
    for url in ("http://example.com/a.mp4", "https://127.0.0.1/a.mp4",
                "https://example.com/private", "https://user:pass@example.com/a.mp4",
                "https://example.com:8443/a.mp4", "https://example.com/a.mp4#fragment"):
        try:
            direct_media_url(url)
            raise AssertionError(url)
        except ValueError:
            pass
    assert direct_media_url("https://example.com/a.mp4?signature=secret") == ("example.com", ".mp4")
    with tempfile.TemporaryDirectory(prefix="clippingai-link-import-") as temporary:
        temp = Path(temporary)
        source = temp / "source.mp4"
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=160x96:rate=12:duration=2", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=2", "-map", "0:v", "-map", "1:a",
                        "-c:v", "libx264", "-c:a", "aac", str(source)], check=True)
        destination = temp / "download.mp4"
        with patch("link_import.socket.getaddrinfo", return_value=[(0, 0, 0, "", ("127.0.0.1", 443))]):
            try:
                download_direct_media("https://example.com/a.mp4", destination, 80 * 1024 * 1024)
                raise AssertionError("private DNS accepted")
            except ValueError as error:
                assert "内网" in str(error)

        def fake_curl(command, **kwargs):
            assert "--resolve" in command and "example.com:443:93.184.215.14" in command
            assert "--max-filesize" in command and "--noproxy" in command
            assert "--location" not in command and "https://example.com/a.mp4?signature=secret" not in command
            assert "signature=secret" in kwargs["input"]
            destination.write_bytes(source.read_bytes())
            return SimpleNamespace(returncode=0, stdout="200", stderr="")

        with patch("link_import.socket.getaddrinfo", return_value=[(0, 0, 0, "", ("93.184.215.14", 443))]), \
             patch("link_import.subprocess.run", side_effect=fake_curl):
            assert download_direct_media("https://example.com/a.mp4?signature=secret", destination,
                                         80 * 1024 * 1024) == ".mp4"
        with patch("link_import.socket.getaddrinfo", return_value=[(0, 0, 0, "", ("93.184.215.14", 443))]), \
             patch("link_import.subprocess.run", return_value=SimpleNamespace(returncode=0, stdout="302", stderr="")):
            try:
                download_direct_media("https://example.com/a.mp4", destination, 80 * 1024 * 1024)
                raise AssertionError("redirect accepted")
            except ValueError as error:
                assert "跳转" in str(error)
            assert not destination.exists()

        os.environ.update(AI_CUT_DATA_DIR=str(temp / "data"), AI_CUT_AUTH_MODE="local", AI_CUT_STORAGE="local")
        import app as service
        rights = {"material_rights": True, "portrait_rights": "authorized",
                  "music_rights": "authorized", "evidence_note": "自制合成视频"}

        def fake_download(url, output, max_bytes):
            assert max_bytes <= 80 * 1024 * 1024
            output.write_bytes(source.read_bytes())

        with patch.object(service, "download_direct_media", side_effect=fake_download), \
             patch.object(service, "enqueue"), patch.object(service, "analyze_short_clips"):
            client = TestClient(service.app)
            response = client.post("/clips/import-url", json={"url": "https://example.com/a.mp4",
                                                             "language": "zh", "rights": rights})
            assert response.status_code == 202, response.text
            job_id = response.json()["id"]
            job = service.read(job_id)
            assert job["input_method"] == "direct_https"
            assert (service.folder(job_id) / "import-url.txt").read_text() == "https://example.com/a.mp4"
            service.download_and_analyze_short_clip(job_id)
            assert not (service.folder(job_id) / "import-url.txt").exists()
            assert (service.folder(job_id) / "source.mp4").read_bytes() == source.read_bytes()
            response = client.post("/clips/import-url", json={"url": "https://127.0.0.1/a.mp4",
                                                             "language": "zh", "rights": rights})
            assert response.status_code == 422
            client.close()
    print("PASS: direct link validation, private DNS block, pinned curl, bounded download, clip job handoff")


if __name__ == "__main__":
    main()
