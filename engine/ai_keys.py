"""AI key resolution: one shared platform key plus optional bring-your-own keys.

Two rules this module exists to enforce:
- A key supplied by the user is used for the job it came with and nothing else.
  It is held in memory, never written into the job record, the data directory,
  the object store or logs, and it is dropped the moment analysis starts.
- The shared platform key is capped per UTC day, so a shared login cannot turn
  into an open-ended bill.
"""
from __future__ import annotations

import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

# deepseek-chat / deepseek-reasoner were retired on 2026-07-24; the live name is
# the Flash model. Keep the alias in one place so a rename is a one-line change.
DEFAULT_MODEL = "deepseek-flash"
DEFAULT_DAILY_LIMIT = 200

_lock = threading.RLock()
_pending: dict[str, str] = {}


def model() -> str:
    return os.environ.get("DEEPSEEK_MODEL", "").strip() or DEFAULT_MODEL


def platform_key() -> str:
    return os.environ.get("DEEPSEEK_API_KEY", "").strip()


def daily_limit() -> int:
    raw = os.environ.get("AI_CUT_PLATFORM_AI_DAILY_LIMIT", "").strip()
    if not raw:
        return DEFAULT_DAILY_LIMIT
    try:
        return max(0, int(raw))
    except ValueError:
        return DEFAULT_DAILY_LIMIT


def clean(key: str | None) -> str:
    """Reject anything that cannot be an HTTP bearer token before it is forwarded."""
    value = (key or "").strip()
    if not value:
        return ""
    if len(value) > 200 or any(not 33 <= ord(char) <= 126 for char in value):
        raise ValueError("That API key contains characters a bearer token cannot contain. Paste the key exactly as the provider issued it.")
    return value


def resolve(supplied: str | None) -> tuple[str, str]:
    """Prefer the caller's own key. Returns (key, source) where source is byok/platform/''."""
    own = clean(supplied)
    if own:
        return own, "byok"
    shared = platform_key()
    return (shared, "platform") if shared else ("", "")


def stash(job_id: str, key: str) -> None:
    with _lock:
        _pending[job_id] = key


def take(job_id: str) -> str:
    """Hand the key to the worker exactly once; later calls see nothing."""
    with _lock:
        return _pending.pop(job_id, "")


def drop(job_id: str) -> None:
    with _lock:
        _pending.pop(job_id, None)


def _usage_file(data_dir: Path) -> Path:
    return Path(data_dir) / "platform_ai_usage.json"


def _today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _load(data_dir: Path) -> dict:
    try:
        stored = json.loads(_usage_file(data_dir).read_text())
    except (OSError, ValueError):
        stored = {}
    if not isinstance(stored, dict) or stored.get("date") != _today():
        return {"date": _today(), "used": 0, "limit": daily_limit()}
    try:
        used = max(0, int(stored.get("used", 0)))
    except (TypeError, ValueError):
        used = 0
    return {"date": _today(), "used": used, "limit": daily_limit()}


def remaining(data_dir: Path) -> int:
    with _lock:
        state = _load(data_dir)
    return max(0, state["limit"] - state["used"])


def allow_platform(data_dir: Path) -> bool:
    """Cheap pre-check before a large upload is accepted."""
    return remaining(data_dir) > 0


def consume_platform(data_dir: Path) -> bool:
    """Reserve one shared-key job for today. False means the daily cap is reached."""
    with _lock:
        state = _load(data_dir)
        if state["used"] >= state["limit"]:
            return False
        state["used"] += 1
        try:
            _usage_file(data_dir).write_text(json.dumps(state))
        except OSError:
            # Never block a user because the counter could not be written.
            return True
        return True
