#!/usr/bin/env python3
"""隔离临时目录：双用户权限、单文件续传、真实渲染与人工出库。"""
import json
import os
import secrets
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main():
    with tempfile.TemporaryDirectory(prefix="ai-cut-integration-") as temporary:
        root = Path(temporary)
        os.environ.update(AI_CUT_DATA_DIR=str(root / "data"), AI_CUT_AUTH_MODE="token",
                          AI_CUT_TOKEN_SECRET=secrets.token_hex(32), AI_CUT_MAX_UPLOAD_BYTES="1048576")
        import app
        from access_control import encode, issue_token, verify_token
        from batch_mix import run, FF
        from fastapi import HTTPException
        from fastapi.testclient import TestClient

        token_a, token_b = issue_token("creator_a"), issue_token("creator_b")
        a = TestClient(app.app, headers={"Authorization": "Bearer " + token_a})
        b = TestClient(app.app, headers={"Authorization": "Bearer " + token_b})
        anonymous = TestClient(app.app)
        assert anonymous.get('/health').status_code == 200
        assert anonymous.post('/jobs', content=b'bad multipart', headers={'content-type': 'multipart/form-data'}).status_code == 401
        assert anonymous.post('/batches/sessions', json={'expected_files': 1}).status_code == 401
        assert anonymous.get('/batches/reports/product', headers={'Authorization': 'Bearer tampered'}).status_code == 401
        # 签名有效但过期的令牌也必须拒绝。
        import hashlib, hmac
        expired = encode(json.dumps({'v': 1, 'sub': 'creator_a', 'iat': int(time.time())-10, 'exp': int(time.time())-1}).encode())
        expired += '.' + encode(hmac.new(os.environ['AI_CUT_TOKEN_SECRET'].encode(), expired.encode(), hashlib.sha256).digest())
        try:
            verify_token(expired)
            raise AssertionError('expired token accepted')
        except HTTPException as exc:
            assert exc.status_code == 401

        run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=2',
             '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-c:a', 'aac', str(root/'v.mp4')])
        run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:size=320x240', '-frames:v', '1', str(root/'i.png')])
        video, image = (root/'v.mp4').read_bytes(), (root/'i.png').read_bytes()
        created = a.post('/batches/sessions', json={'expected_files': 2, 'metrics_opt_in': True, 'client_id': 'forged_b'})
        assert created.status_code == 201, created.text
        batch = created.json()
        assert batch['owner_id'] == batch['client_id'] == 'creator_a'
        url = '/batches/' + batch['id']
        assert b.get(url).status_code == 404
        assert b.post(url+'/materials', files={'file': ('v.mp4', video)}, data={'upload_id': 'v1'}).status_code == 404
        assert a.post(url+'/complete').status_code == 409
        assert a.post(url+'/materials', files={'file': ('i.png', b'')}, data={'upload_id': 'empty'}).status_code == 422
        invalid = a.post(url+'/materials', files={'file': ('i.png', b'broken')}, data={'upload_id': 'invalid'})
        assert invalid.status_code == 422, (invalid.status_code, invalid.text)
        assert a.post(url+'/materials', files={'file': ('i.png', b'x'*1048577)}, data={'upload_id': 'large'}).status_code == 413
        assert not list((root/'data/batches'/batch['id']).glob('.upload-*'))

        def upload(key, name, content):
            return a.post(url+'/materials', files={'file': (name, content)}, data={'upload_id': key})

        first = upload('v1', 'v.mp4', video)
        assert first.status_code == 201, first.text
        assert first.json()['material']['size_bytes'] == len(video)
        assert upload('v1', 'v.mp4', video).json()['reused']
        assert upload('v1', 'i.png', image).status_code == 409
        rights = {'material_rights': True, 'portrait_rights': 'not_applicable', 'music_rights': 'authorized', 'evidence_note': '自生成图像与正弦波'}
        plan = {'plans': [{'hook': 'scene', 'clips': [{'material_id': 'm1', 'duration': 1}, {'material_id': 'm2', 'duration': .5}]}],
                'ratio': '1:1', 'duration_max_sec': 2, 'confirmed': True, 'rights': rights}
        assert a.post(url+'/render', json=plan).status_code == 409
        # 同一操作的并发重传与第二个文件并行，仍只保留两个素材。
        with ThreadPoolExecutor(max_workers=3) as pool:
            responses = list(pool.map(lambda args: upload(*args), [('v1', 'v.mp4', video), ('i1', 'i.png', image), ('i1', 'i.png', image)]))
        assert all(r.status_code == 201 for r in responses), [r.text for r in responses]
        complete = a.post(url+'/complete')
        assert complete.status_code == 200 and len(complete.json()['materials']) == 2
        assert a.post(url+'/complete').json()['status'] == 'review'
        assert upload('i1', 'i.png', image).json()['reused']
        assert upload('new', 'i.png', image).status_code == 409
        # 批次总额度与单文件额度分别检查，失败不破坏已提交文件。
        from fastapi import FastAPI
        from batch_mix import make_batch_router
        limited_app = FastAPI()
        limited_app.include_router(make_batch_router(app.DATA, len(video)+len(image)-1))
        limited = TestClient(limited_app, headers={'Authorization':'Bearer '+token_a})
        limited_id = limited.post('/batches/sessions', json={'expected_files':2}).json()['id']
        limited_url = '/batches/'+limited_id
        assert limited.post(limited_url+'/materials', files={'file':('v.mp4',video)}, data={'upload_id':'v'}).status_code == 201
        assert limited.post(limited_url+'/materials', files={'file':('i.png',image)}, data={'upload_id':'i'}).status_code == 413
        assert len(limited.get(limited_url).json()['materials']) == 1
        assert not list((app.DATA/'batches'/limited_id).glob('.upload-*'))
        assessment = {**{k:'A' for k in ['clarity','exposure','subject','stability','noise']}, 'reviewer':'tester','notes':'合成素材技术检查'}
        for material in complete.json()['materials']:
            mid = material['id']
            assert a.post(url+f'/materials/{mid}/diagnosis', json=assessment).status_code == 200
            assert b.get(url+f'/materials/{mid}/preview').status_code == 404
            assert b.post(url+f'/materials/{mid}/diagnosis', json=assessment).status_code == 404
        assert a.post(url+'/render', json=plan).status_code == 202

        def wait(client, path, terminal):
            for _ in range(300):
                state = client.get(path).json()
                if state['status'] in terminal:
                    return state
                time.sleep(.1)
            raise AssertionError('后台任务超时')

        state = wait(a, url, {'done', 'failed'})
        assert state['status'] == 'done', state
        assert state['outputs']['scene']['quality']['passed'], state
        out = url+'/outputs/scene'
        assert a.get(out).status_code == 409
        review = {'caption_text':'not_applicable', 'av_sync':'pass', 'caption_dwell':'not_applicable',
                  'claims':'pass', 'reviewer':'tester', 'notes':'合成素材，无口播字幕或商业声明'}
        for suffix in ['', '/preview', '/subtitles']:
            assert b.get(out+suffix).status_code == 404
        assert b.post(out+'/review', json=review).status_code == 404
        assert b.post(url+'/render', json=plan).status_code == 404
        assert a.post(out+'/review', json=review).status_code == 200
        assert a.get(out).status_code == 200
        assert a.get('/batches/reports/product').json()['opted_in_generated_outputs'] == 1
        assert b.get('/batches/reports/product').json()['opted_in_generated_outputs'] == 0

        job = a.post('/jobs', files={'video': ('v.mp4', video)}, data={'transcript':'[00:00] 合成测试', 'rights':json.dumps(rights)}).json()['id']
        job_url = '/jobs/'+job
        assert wait(a, job_url, {'review','failed'})['status'] == 'review'
        assert a.get(job_url).json()['owner_id'] == 'creator_a'
        for suffix in ['', '/transcript', '/source', '/preview', '/subtitles', '/download']:
            assert b.get(job_url+suffix).status_code == 404
        for suffix, body in [('/render', {'cuts':[], 'word_edits':{}}), ('/review', review), ('/retry', {})]:
            assert b.post(job_url+suffix, json=body).status_code == 404
        assert b.post(job_url+'/music',files={'file':('v.mp4',video)},data={'rights_confirmed':'true','rights_note':'test'}).status_code == 404

        processing = a.post('/process', files={'file':('i.png',image)}, data={'operation':'enhance','rights_confirmed':'true','rights_note':'自生成'}).json()['id']
        process_url = '/process/'+processing
        assert wait(a, process_url, {'done','failed'})['status'] == 'done'
        assert a.get(process_url).json()['owner_id'] == 'creator_a'
        for suffix in ['', '/source', '/preview', '/download']:
            assert b.get(process_url+suffix).status_code == 404
        assert b.post(process_url+'/review', json={'approved':True,'notes':'test'}).status_code == 404
        assert anonymous.post('/realtime/beauty').status_code == 401
        # 旧的匿名任务只归本地模式，不能被 token 用户接管。
        old_id = 'a'*32
        old = root/'data'/old_id
        old.mkdir(); (old/'job.json').write_text(json.dumps({'id':old_id,'status':'review'}))
        assert a.get('/jobs/'+old_id).status_code == 404

        browser = TestClient(app.app, base_url='https://testserver')
        session = browser.post('/auth/session', headers={'Authorization':'Bearer '+token_a})
        assert session.status_code == 200 and 'HttpOnly' in session.headers['set-cookie'] and 'Secure' in session.headers['set-cookie']
        assert browser.get(url+'/materials/m1/preview').status_code == 200
        assert browser.post('/auth/session').status_code == 401
        assert browser.post(url+'/complete', headers={'Origin':'https://other.example'}).status_code == 403
        assert browser.delete('/auth/session').status_code == 200
        assert browser.get(url).status_code == 401
        report = {'authentication':'passed','two_user_isolation':'passed','resumable_single_file_upload':'passed',
                  'concurrent_idempotence':'passed','real_render_and_review':'passed','cookie_media_session':'passed',
                  'legacy_local_record_protection':'passed','real_wechat_device':'not_tested'}
        report_path = Path(__file__).resolve().parents[1]/'out/dev-evidence/miniprogram-integration-report.json'
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n')
        print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
