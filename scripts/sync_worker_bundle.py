#!/usr/bin/env python3
"""Regenerate the prebuilt Worker bundle from cloudflare/worker.js.

The bundle is a gitignored Cloudflare build artifact. Normally `cf build`
produces it, but that also rebuilds the container image, which needs far more
disk than a beta laptop has. This script performs the small, deterministic
source-to-bundle transform that the bundler applies to this single-file Worker,
so worker.js stays the one source of truth.

Transforms (verified against a real cf-generated bundle):
- keep the cloudflare:workers import, add the source marker comment
- const/let -> var
- `export class X` -> `class X`
- `export default {` -> `var worker_entry_default = {`
- append the ESM re-export used by the Workers runtime
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "cloudflare" / "worker.js"
PAGES = ROOT / "cloudflare" / "pages.js"
DST = ROOT / ".cloudflare/output/v1/workers/default/bundle/index.js"


def main():
    source = SRC.read_text()
    # Inline pages.js: the prebuilt bundle must be self-contained.
    page_import = 'import { HOME_HTML, FEATURES_HTML, PRICING_HTML } from "./pages.js";'
    if page_import in source:
        pages_src = PAGES.read_text()
        pages_src = re.sub(r"\bconst\b", "var", pages_src)
        pages_src = re.sub(r"\blet\b", "var", pages_src)
        pages_src = re.sub(r"^export\s+", "", pages_src, flags=re.MULTILINE)
        source = source.replace(
            page_import,
            "// cloudflare/pages.js\n" + pages_src.rstrip() + "\n",
            1,
        )
    if "import { DurableObject }" not in source:
        raise SystemExit("Unexpected worker.js: cloudflare import missing")
    if "export default {" not in source:
        raise SystemExit("Unexpected worker.js: default export missing")

    out = source.rstrip() + "\n"
    out = out.replace("export class ClipRenderer", "class ClipRenderer")
    out = out.replace("export default {", "var worker_entry_default = {", 1)
    out = re.sub(r"\bconst\b", "var", out)
    out = re.sub(r"\blet\b", "var", out)
    out = out.replace(
        'import { DurableObject } from "cloudflare:workers";\n',
        'import { DurableObject } from "cloudflare:workers";\n// cloudflare/worker.js\n',
        1,
    )
    out = out.rstrip() + "\nexport { ClipRenderer, worker_entry_default as default };\n"

    DST.parent.mkdir(parents=True, exist_ok=True)
    DST.write_text(out)
    print(f"Wrote {DST.relative_to(ROOT)} ({len(out)} bytes)")


if __name__ == "__main__":
    main()
