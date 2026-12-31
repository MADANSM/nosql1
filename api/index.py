"""Vercel Serverless Function entrypoint for the FastAPI backend."""
import os
import sys
from pathlib import Path

# Matplotlib requires a writable cache directory on Vercel's read-only filesystem.
if os.environ.get("VERCEL"):
    os.environ.setdefault("MPLCONFIGDIR", "/tmp/matplotlib")

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402, F401
