import json
import logging
import os
import time
from functools import lru_cache
from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException

from app.config import settings
from app.schemas.prediction import (
    ModelVersions,
    OverallPrediction,
    PredictMetadata,
    PredictRequest,
    PredictResponse,
    TimingInfo,
)
from app.services.model_loader import model_manager
from app.services.predictor import median_latency_ms, predict_bert, predict_lr, predict_lstm

logger = logging.getLogger(__name__)

router = APIRouter()

MODEL_VERSIONS = ModelVersions(lr="1.0.0", lstm="1.0.0", bert="1.0.0")
PREDICTORS = {"lr": predict_lr, "lstm": predict_lstm, "bert": predict_bert}
DISPLAY_NAMES = {"lr": "Logistic Regression", "lstm": "Bi-LSTM", "bert": "BERT"}
LOADED_KEYS = {"lr": "logistic_regression", "lstm": "lstm", "bert": "bert"}


@router.post("/predict", response_model=PredictResponse)
def predict(request: PredictRequest):
    start = time.perf_counter()
    results: Dict[str, Any] = {}
    errors: List[Dict[str, str]] = []

    for key in request.models:
        try:
            results[key] = PREDICTORS[key](request.text)
        except Exception:
            logger.exception("Inference failed for %s", key)
            errors.append({"model": key, "error": "Inference unavailable"})

    if not results:
        raise HTTPException(status_code=503, detail="No models available")

    pos = sum(1 for r in results.values() if r.label == "Positive")
    neg = len(results) - pos
    if pos > neg:
        label = "Positive"
    elif neg > pos:
        label = "Negative"
    else:
        label = "Mixed / No Consensus"

    return PredictResponse(
        overall=OverallPrediction(
            label=label,
            agreement=f"{max(pos, neg)}/{len(results)}",
            # Worth a human look when the verdict is negative or the models disagree.
            needs_human_review=label != "Positive" or min(pos, neg) > 0,
        ),
        models=results,
        timing=TimingInfo(total_ms=(time.perf_counter() - start) * 1000),
        metadata=PredictMetadata(model_versions=MODEL_VERSIONS),
        errors=errors or None,
    )


@router.get("/health")
def health_check() -> Dict[str, Any]:
    loaded = model_manager.models_loaded
    return {
        "status": "healthy" if any(loaded.values()) else "degraded",
        "models_loaded": dict(loaded),
        "load_errors": {k: "failed to load" for k in model_manager.load_errors},
        "version": settings.VERSION,
    }


@router.get("/models")
def get_models() -> Dict[str, Any]:
    return {
        "lr": {
            "name": "Logistic Regression (TF-IDF)",
            "type": "Machine Learning",
            "version": MODEL_VERSIONS.lr,
            "description": "Word and bigram TF-IDF features with a linear classifier",
        },
        "lstm": {
            "name": "Bi-LSTM",
            "type": "Deep Learning",
            "version": MODEL_VERSIONS.lstm,
            "description": "Bidirectional LSTM over a learned word embedding",
        },
        "bert": {
            "name": "BERT (Fine-Tuned)",
            "type": "Transformer",
            "version": MODEL_VERSIONS.bert,
            "description": "bert-base-uncased fine-tuned for binary sentiment",
        },
    }


def _dir_size(path: str) -> int:
    if os.path.isfile(path):
        return os.path.getsize(path)
    total = 0
    for root, _, files in os.walk(path):
        total += sum(os.path.getsize(os.path.join(root, f)) for f in files)
    return total


@lru_cache(maxsize=1)
def _static_model_facts() -> Dict[str, Dict[str, Any]]:
    """Parameter counts and on-disk sizes, read from the loaded models."""
    facts: Dict[str, Dict[str, Any]] = {k: {"params": None, "sizeBytes": None} for k in PREDICTORS}
    if model_manager.models_loaded["logistic_regression"]:
        m = model_manager.lr_model
        facts["lr"] = {
            "params": int(m.coef_.size + m.intercept_.size),
            "sizeBytes": _dir_size(os.path.join(settings.MODELS_ML_DIR, "sentiment_model.pkl"))
            + _dir_size(os.path.join(settings.MODELS_ML_DIR, "tfidf_vectorizer.pkl")),
        }
    if model_manager.models_loaded["lstm"]:
        facts["lstm"] = {
            "params": int(model_manager.lstm_model.count_params()),
            "sizeBytes": _dir_size(os.path.join(settings.MODELS_LSTM_DIR, "best_lstm_model.keras")),
        }
    if model_manager.models_loaded["bert"]:
        facts["bert"] = {
            "params": int(sum(p.numel() for p in model_manager.bert_model.parameters())),
            "sizeBytes": _dir_size(settings.MODELS_BERT_DIR),
        }
    return facts


@router.get("/metrics")
def get_metrics() -> List[Dict[str, Any]]:
    """Accuracy on the IMDb test set (from results/imdb_test.json) plus live facts."""
    try:
        with open(settings.RESULTS_PATH, encoding="utf-8") as f:
            report = json.load(f)
    except (OSError, ValueError) as err:
        logger.exception("Could not read %s", settings.RESULTS_PATH)
        raise HTTPException(status_code=503, detail="Evaluation results unavailable") from err

    facts = _static_model_facts() if any(model_manager.models_loaded.values()) else {}
    rows = []
    for key, name in DISPLAY_NAMES.items():
        m = report.get("models", {}).get(key)
        if not m:
            continue
        rows.append(
            {
                "modelKey": key,
                "modelName": name,
                "accuracy": round(m["accuracy"] * 100, 2),
                "precision": round(m["precision"] * 100, 2),
                "recall": round(m["recall"] * 100, 2),
                "f1": round(m["f1"] * 100, 2),
                "threshold": m.get("threshold"),
                "evaluatedOn": f"{report.get('dataset', 'IMDb')} {report.get('split', 'test')} split, n={m['n']}",
                "inferenceMs": median_latency_ms(key),
                "loaded": model_manager.models_loaded[LOADED_KEYS[key]],
                **facts.get(key, {}),
            }
        )
    return rows
