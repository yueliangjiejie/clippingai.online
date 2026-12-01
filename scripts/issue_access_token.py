#!/usr/bin/env python3
"""仅可信服务/联调终端使用；签名密钥从环境读取，不能放在小程序中。"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from access_control import issue_token

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("user_id", help="网关验证登录后映射的内部用户 ID")
    parser.add_argument("--ttl", type=int, default=3600)
    args = parser.parse_args()
    print(issue_token(args.user_id, args.ttl))
