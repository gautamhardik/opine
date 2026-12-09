"""Shared test setup: put ml_service on the path and start the API without models."""

import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml_service"))

os.environ.setdefault("LOAD_MODELS", "false")
os.environ.setdefault("KERAS_BACKEND", "torch")


def _is_real_file(path: Path) -> bool:
    """False for a missing file or a Git LFS pointer (LFS objects not pulled)."""
    if not path.exists():
        return False
    with open(path, "rb") as f:
        return not f.read(64).startswith(b"version https://git-lfs")


MODEL_FILES = [
    ROOT / "models_ml" / "sentiment_model.pkl",
    ROOT / "models_lstm" / "best_lstm_model.keras",
    ROOT / "models_bert" / "tuned" / "model.safetensors",
]
MODELS_AVAILABLE = all(_is_real_file(p) for p in MODEL_FILES)

requires_models = pytest.mark.skipif(not MODELS_AVAILABLE, reason="model files not present (run `git lfs pull`)")
