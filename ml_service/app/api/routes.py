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
from app.services.predictor import has_known_words, median_latency_ms, predict_bert, predict_lr, predict_lstm

logger = logging.getLogger(__name__)

router = APIRouter()

MODEL_VERSIONS = ModelVersions(lr="1.0.0", lstm="1.0.0", bert="1.0.0")
PREDICTORS = {"lr": predict_lr, "lstm": predict_lstm, "bert": predict_bert}
DISPLAY_NAMES = {"lr": "Logistic Regression", "lstm": "Bi-LSTM", "bert": "BERT"}
LOADED_KEYS = {"lr": "logistic_regression", "lstm": "lstm", "bert": "bert"}
# Below this confidence (0.5 = at the decision threshold, 1.0 = as far from it as possible)
# a verdict is treated as unsure.
LOW_CONFIDENCE = 0.6


@router.post("/predict", response_model=PredictResponse)
def predict(request: PredictRequest):
    start = time.perf_counter()
    results: Dict[str, Any] = {}
    errors: List[Dict[str, str]] = []

    if not has_known_words(request.text):
        raise HTTPException(status_code=422, detail="no_known_words")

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
            # Worth a human look when the models disagree, one of them failed, or one is unsure.
            needs_human_review=min(pos, neg) > 0
            or bool(errors)
            or any(r.confidence < LOW_CONFIDENCE for r in results.values()),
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
        "status": "healthy" if all(loaded.values()) else "degraded",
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


# Other kinds of text, measured with scripts/evaluate_imdb.py and stored next to RESULTS_PATH.
# A missing file is skipped.
EXTRA_TEST_SETS = (
    ("restaurants", "Restaurant reviews (Yelp)", "yelp_test_2000.json"),
    ("products", "Product reviews (Amazon)", "amazon_test_2000.json"),
    ("tweets", "Tweets", "tweets_test_2000.json"),
)


def _test_set(key: str, label: str, report: Dict[str, Any], model_key: str) -> Dict[str, Any] | None:
    m = report.get("models", {}).get(model_key)
    if not m:
        return None
    return {
        "key": key,
        "label": label,
        "n": m["n"],
        "baseline": round(report.get("majority_class_accuracy", 0.5) * 100, 2),
        **{k: round(m[k] * 100, 2) for k in ("accuracy", "precision", "recall", "f1")},
    }


def _extra_reports() -> List[tuple]:
    folder = os.path.dirname(settings.RESULTS_PATH)
    reports = []
    for key, label, name in EXTRA_TEST_SETS:
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as f:
                reports.append((key, label, json.load(f)))
        except (OSError, ValueError):
            continue
    return reports


@router.get("/metrics")
def get_metrics() -> List[Dict[str, Any]]:
    """Accuracy on the IMDb test set (results/imdb_test.json) and other test sets, plus live facts."""
    try:
        with open(settings.RESULTS_PATH, encoding="utf-8") as f:
            report = json.load(f)
    except (OSError, ValueError) as err:
        logger.exception("Could not read %s", settings.RESULTS_PATH)
        raise HTTPException(status_code=503, detail="Evaluation results unavailable") from err

    facts = _static_model_facts() if any(model_manager.models_loaded.values()) else {}
    try:
        return _metric_rows(report, facts, _extra_reports())
    except (KeyError, TypeError, AttributeError) as err:
        logger.exception("Malformed %s", settings.RESULTS_PATH)
        raise HTTPException(status_code=503, detail="Evaluation results unavailable") from err


def _metric_rows(
    report: Dict[str, Any], facts: Dict[str, Dict[str, Any]], extra: List[tuple] = ()
) -> List[Dict[str, Any]]:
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
        sets = [_test_set("films", "Film reviews (IMDb)", report, key)]
        for set_key, label, other in extra:
            try:
                sets.append(_test_set(set_key, label, other, key))
            except (KeyError, TypeError, AttributeError):
                logger.warning("Skipping malformed %s results", set_key)
        rows[-1]["testSets"] = [t for t in sets if t]
    return rows
