from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CONTENT_DIR = Path(os.environ.get("PRACTICE_CONTENT_DIR", str(PROJECT_ROOT / "content")))
DEFAULT_DATA_DIR = Path(os.environ.get("PRACTICE_DATA_DIR", str(PROJECT_ROOT / "data")))
DEFAULT_DB_PATH = Path(
    os.environ.get("PRACTICE_DB_PATH", str(DEFAULT_DATA_DIR / "progress.sqlite3"))
)
DEFAULT_FRONTEND_DIST_DIR = Path(
    os.environ.get("PRACTICE_FRONTEND_DIST_DIR", str(PROJECT_ROOT / "frontend" / "dist"))
)

JUDGE_PYTHON_TIMEOUT_SEC = 3.0
JUDGE_CPP_COMPILE_TIMEOUT_SEC = 10.0
JUDGE_CPP_RUN_TIMEOUT_SEC = 2.0
JUDGE_MAX_OUTPUT_CHARS = 65536
