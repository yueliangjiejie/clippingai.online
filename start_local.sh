#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo '请先按 README 安装项目虚拟环境。'
  exit 1
fi
if [ -f .env ]; then
  exec .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8765 --env-file .env
else
  exec .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8765
fi
