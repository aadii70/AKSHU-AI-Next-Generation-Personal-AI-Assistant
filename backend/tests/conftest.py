"""Test setup: use a temporary SQLite database, never the real akshu.db."""
import os
import pathlib
import sys
import tempfile

BACKEND = pathlib.Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

_DB_PATH = pathlib.Path(tempfile.gettempdir()) / "akshu_v2_test.db"
for suffix in ("", "-journal", "-wal", "-shm"):
    p = pathlib.Path(str(_DB_PATH) + suffix)
    if p.exists():
        try:
            p.unlink()
        except Exception:
            pass
os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///" + _DB_PATH.as_posix()
os.environ.setdefault("JWT_SECRET", "test-secret")
# Keep tests offline: the provider keys from the real .env must not be used.
os.environ["LLM_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""
os.environ["ANTHROPIC_API_KEY"] = ""
