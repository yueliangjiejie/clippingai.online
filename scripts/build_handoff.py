#!/usr/bin/env python3
"""按明确白名单更新联调包；不含密钥、模型、环境、用户素材或缓存。"""
import hashlib
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    import app
    handoff = ROOT/'交接'
    handoff.mkdir(exist_ok=True)
    (handoff/'openapi.json').write_text(json.dumps(app.app.openapi(), ensure_ascii=False, indent=2)+'\n')
    files = set()
    for pattern in ('*.py', '*.md', 'requirements*.txt', 'requirements*.lock', 'scripts/*.py',
                    'scripts/*.sh', 'scripts/*.js', '集成/*.js', '集成/*.md', 'evaluation/*.json',
                    'third_party/fastdvdnet/*.py', 'third_party/fastdvdnet/*.json'):
        files.update(ROOT.glob(pattern))
    for name in ('.env.example', '.gitignore', 'hotwords.txt', 'start_local.sh', 'web/index.html',
                 '交接/openapi.json', '交接/小程序联调交接说明.md'):
        files.add(ROOT/name)
    files.add(ROOT/'third_party/fastdvdnet/LICENSE')
    for name in ('model-hashes.json', 'stage1-report.json', 'visual-report.json', 'web-report.json',
                 'miniprogram-integration-report.json', 'ui-refresh/report.json',
                 'advanced-model-hashes.json', 'semantic-local_rules-report.json', 'semantic-local_semantic-report.json',
                 'semantic-v2-failed-reference.json', 'temporal-report.json', 'packaging-report.json',
                 'temporal-comparison.png', 'template-clear.png', 'template-bright.png', 'template-vlog.png',
                 'ui-refresh/image-desktop.png', 'ui-refresh/live-desktop.png',
                 'ui-refresh/talk-desktop.png', 'ui-refresh/talk-mobile.png'):
        files.add(ROOT/'out/dev-evidence'/name)
    manifest = {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(files)}
    manifest_file = handoff/'manifest.sha256.json'
    manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n')
    files.add(manifest_file)
    destination = handoff/'小程序联调交付-20261201.zip'
    pending = destination.with_suffix('.tmp')
    with zipfile.ZipFile(pending, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(files):
            archive.write(path, 'ai-cut-backend/'+str(path.relative_to(ROOT)))
    with zipfile.ZipFile(pending) as archive:
        assert archive.testzip() is None
        for name, digest in manifest.items():
            assert hashlib.sha256(archive.read('ai-cut-backend/'+name)).hexdigest() == digest
        assert not any(part in {'.env', '.venv', 'data', 'models', '__pycache__', '.cache'}
                       for name in archive.namelist() for part in Path(name).parts)
    pending.replace(destination)
    print(json.dumps({'archive':str(destination), 'files':len(files), 'bytes':destination.stat().st_size,
                      'sha256':hashlib.sha256(destination.read_bytes()).hexdigest()}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
