#!/usr/bin/env python3
"""Private login and ephemeral-disk recovery, using an isolated in-memory R2 double."""
import copy
import json
import os
import secrets
import shutil
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-readiness-") as temporary:
        from web_login import password_hash
        password, salt = secrets.token_urlsafe(20), secrets.token_hex(16)
        os.environ.update(AI_CUT_DATA_DIR=str(Path(temporary) / "data"), AI_CUT_AUTH_MODE="token",
                          AI_CUT_STORAGE="local", AI_CUT_TOKEN_SECRET=secrets.token_hex(32),
                          AI_CUT_PUBLIC_ORIGIN="https://clippingai.online",
                          AI_CUT_LOGIN_PASSWORD_HASH=salt + ":" + password_hash(password, salt))
        import app
        from access_control import COOKIE, issue_token
        from fastapi.testclient import TestClient
        client = TestClient(app.app, base_url="https://clippingai.online", follow_redirects=False)
        assert client.get('/auth/status').json()['authenticated'] is False
        assert client.get('/').status_code == 200
        assert '本地内测' in client.get('/').text
        assert '内测版' in client.get('/app').text
        assert client.post('/auth/login', json={'password': password},
                           headers={'Origin': 'https://other.invalid'}).status_code == 403
        assert client.post('/auth/login', json={'password': 'invalid'}).status_code == 401
        response = client.post('/auth/login', json={'password': password},
                               headers={'Origin': 'https://clippingai.online'})
        assert response.status_code == 200 and response.json() == {'ok': True}
        cookie = response.headers['set-cookie'].lower()
        assert 'httponly' in cookie and 'secure' in cookie and 'samesite=strict' in cookie
        assert client.get('/auth/status').json()['authenticated'] is True
        assert client.get('/clips/' + 'a' * 32, headers={'Origin': 'https://other.invalid'}).status_code == 403

        job_id = 'a' * 32
        record = {'id': job_id, 'owner_id': 'owner', 'workflow': 'short_clips',
                  'status': 'rendering', 'operation': 'render', 'filename': 'source.mp4',
                  'object_storage': {'backend': 'r2', 'bucket': 'clippingai'},
                  'candidates': [{'id': 'clip-01', 'start': 0, 'end': 1}],
                  'selected_clip_ids': ['clip-01']}
        cloud_records = {('owner', job_id): copy.deepcopy(record)}
        cloud_files = {'source.mp4': b'private source fixture',
                       'source_transcript.json': json.dumps({'segments': []}).encode()}
        class StorageDouble:
            bucket = 'clippingai'
            def load_job(self, owner, job):
                return copy.deepcopy(cloud_records.get((owner, job)))
            def save_job(self, job):
                cloud_records[(job['owner_id'], job['id'])] = copy.deepcopy(job)
            def restore_file(self, owner, job, name, path):
                assert owner == 'owner' and job == job_id
                path.write_bytes(cloud_files[name])
        storage = StorageDouble()
        with patch.object(app, 'get_storage', return_value=storage):
            # An authenticated refresh recovers the correct owner's record after disk loss.
            state = client.get('/clips/' + job_id)
            assert state.status_code == 200 and state.json()['status'] == 'interrupted'
            assert (app.folder(job_id) / 'job.json').exists()
            other = TestClient(app.app, headers={'Authorization': 'Bearer ' + issue_token('other')})
            assert other.get('/clips/' + job_id).status_code == 404
            with patch.object(app, 'enqueue') as enqueue:
                response = client.post('/clips/' + job_id + '/retry',
                                       headers={'Origin': 'https://clippingai.online'})
                assert response.status_code == 202
                assert enqueue.call_args.args == (job_id, app.render_short_clips)
                assert cloud_records[('owner', job_id)]['status'] == 'queued'
            app.restore_short_clip_inputs(record)
            for filename, data in cloud_files.items():
                assert (app.folder(job_id) / filename).read_bytes() == data
            # Persisted decisions still exist after a second complete workspace loss.
            shutil.rmtree(app.folder(job_id))
            state = client.get('/clips/' + job_id)
            assert state.status_code == 200 and state.json()['selected_clip_ids'] == ['clip-01']
            assert other.post('/clips/' + job_id + '/retry').status_code == 404

        assert client.delete('/auth/session').status_code == 200
        assert not client.cookies.get(COOKIE)
        assert client.get('/clips/' + job_id).status_code == 401
        for _ in range(5):
            assert client.post('/auth/login', json={'password': 'invalid'}).status_code == 401
        assert client.post('/auth/login', json={'password': password}).status_code == 429
    print('PASS: password login, Secure/HttpOnly cookie, origin checks, logout, login limits, '
          'owner-scoped metadata recovery, explicit retry and source/transcript restoration (offline)')


if __name__ == '__main__':
    main()
