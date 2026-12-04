#!/usr/bin/env python3
"""Check that recent clip jobs belong to the signed-in owner and omit secrets."""
import os
import sys
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-history-") as temporary:
        os.environ.update(AI_CUT_DATA_DIR=temporary, AI_CUT_STORAGE="local",
                          AI_CUT_AUTH_MODE="token", AI_CUT_TOKEN_SECRET="history-test-secret-with-32-characters")
        import app as service
        from access_control import issue_token

        for job_id, owner, status in (("a" * 32, "alice", "done"),
                                      ("b" * 32, "alice", "queued"),
                                      ("c" * 32, "bob", "review")):
            service.folder(job_id).mkdir()
            service.save({"id": job_id, "owner_id": owner, "workflow": "short_clips", "status": status,
                          "progress": 40, "created_at": "2026-12-04T00:00:00+00:00",
                          "source_info": {"duration": 120}, "clip_outputs": [],
                          "rights": {"evidence_note": "private note"}})
        (Path(temporary) / ("d" * 32)).mkdir()
        (Path(temporary) / ("d" * 32) / "job.json").write_text("bad json")
        for job_id, owner, mode in (("e" * 32, "alice", "caption"),
                                    ("f" * 32, "bob", "quick_cut")):
            service.folder(job_id).mkdir()
            service.save({"id": job_id, "owner_id": owner, "mode": mode, "status": "review",
                          "progress": 100, "created_at": "2026-12-04T00:00:00+00:00",
                          "rights": {"evidence_note": "private note"}, "transcript": "private text"})
        client = TestClient(service.app)
        assert client.get("/clips").status_code == 401
        alice = client.get("/clips", headers={"Authorization": "Bearer " + issue_token("alice")})
        assert alice.status_code == 200, alice.text
        assert alice.headers["cache-control"] == "no-store"
        payload = alice.json()
        assert payload["scope"] == "local_jobs_only" and len(payload["jobs"]) == 2
        assert {item["id"] for item in payload["jobs"]} == {"a" * 32, "b" * 32}
        assert all("rights" not in item and "url" not in item for item in payload["jobs"])
        assert next(item for item in payload["jobs"] if item["id"] == "b" * 32)["status"] == "interrupted"
        bob = client.get("/clips", headers={"Authorization": "Bearer " + issue_token("bob")})
        assert len(bob.json()["jobs"]) == 1 and bob.json()["jobs"][0]["id"] == "c" * 32
        talk = client.get("/jobs", headers={"Authorization": "Bearer " + issue_token("alice")})
        assert talk.status_code == 200 and len(talk.json()["jobs"]) == 1
        assert talk.json()["jobs"][0]["id"] == "e" * 32
        assert "transcript" not in talk.json()["jobs"][0] and "rights" not in talk.json()["jobs"][0]
        assert client.get("/jobs/" + "f" * 32,
                          headers={"Authorization": "Bearer " + issue_token("alice")}).status_code == 404
        assert client.get("/clips/" + "c" * 32,
                          headers={"Authorization": "Bearer " + issue_token("alice")}).status_code == 404
        client.close()
    print("PASS: recent clip and talk history, owner isolation, interrupted status, secret omission")


if __name__ == "__main__":
    main()
