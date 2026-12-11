import threading
import time
from collections import deque

import numpy as np
import torch

from app.schemas.prediction import ModelPrediction
from app.services.explainer import generate_reasoning, get_lr_important_words
from app.services.model_loader import model_manager
from app.utils.preprocessing import preprocess_for_bert, preprocess_for_tfidf, text_to_sequence

# Recent per-model latencies, for the live median shown on the "Inside" page.
_LATENCIES = {"lr": deque(maxlen=200), "lstm": deque(maxlen=200), "bert": deque(maxlen=200)}
_LAT_LOCK = threading.Lock()
# Keras and PyTorch models are not guaranteed to be safe for concurrent calls.
_LSTM_LOCK = threading.Lock()
_BERT_LOCK = threading.Lock()


def _record(key: str, ms: float) -> None:
    with _LAT_LOCK:
        _LATENCIES[key].append(ms)


def median_latency_ms(key: str):
    with _LAT_LOCK:
        values = list(_LATENCIES[key])
    return round(float(np.median(values)), 1) if values else None


def _normalize_conf(prob_pos: float, threshold: float) -> float:
    """Map a probability to a 0.5-1.0 confidence relative to the decision threshold."""
    if prob_pos >= threshold:
        return 0.5 + 0.5 * ((prob_pos - threshold) / (1.0 - threshold)) if threshold < 1.0 else 1.0
    return 0.5 + 0.5 * ((threshold - prob_pos) / threshold) if threshold > 0.0 else 1.0


def has_known_words(text: str) -> bool:
    """False when neither the TF-IDF vocabulary nor the Bi-LSTM tokenizer knows any word of the text.

    Such input (emoji, digits, punctuation, non-English text) would otherwise get a
    confident verdict that comes only from the models' biases. When neither model is
    loaded there is nothing to check against, so the text is accepted.
    """
    checked = False
    if model_manager.models_loaded["logistic_regression"]:
        checked = True
        if model_manager.lr_vectorizer.transform([preprocess_for_tfidf(text)]).nnz > 0:
            return True
    if model_manager.models_loaded["lstm"]:
        checked = True
        seq = text_to_sequence(text, model_manager.lstm_tokenizer, int(model_manager.lstm_config.get("max_len", 300)))
        if np.any(seq):
            return True
    return not checked


def predict_lr(text: str, record: bool = True) -> ModelPrediction:
    start = time.perf_counter()
    if not model_manager.models_loaded["logistic_regression"]:
        raise RuntimeError("LR model not loaded")
    vec, mdl = model_manager.lr_vectorizer, model_manager.lr_model

    cleaned = preprocess_for_tfidf(text)
    features = vec.transform([cleaned])
    prob_pos = float(mdl.predict_proba(features)[0, 1])
    label_idx = int(prob_pos >= model_manager.lr_threshold)
    confidence = _normalize_conf(prob_pos, model_manager.lr_threshold)
    top_pos, top_neg = get_lr_important_words(cleaned, vec, mdl, features=features)

    latency_ms = (time.perf_counter() - start) * 1000
    if record:
        _record("lr", latency_ms)
    return ModelPrediction(
        name="The Statistician",
        label="Positive" if label_idx == 1 else "Negative",
        confidence=confidence,
        latency_ms=latency_ms,
        top_positive_words=top_pos,
        top_negative_words=top_neg,
        reasoning=generate_reasoning("lr", confidence, latency_ms),
    )


def predict_lstm(text: str, record: bool = True) -> ModelPrediction:
    start = time.perf_counter()
    if not model_manager.models_loaded["lstm"]:
        raise RuntimeError("LSTM model not loaded")
    cfg = model_manager.lstm_config
    threshold = float(cfg.get("best_threshold", 0.5))

    seq = text_to_sequence(text, model_manager.lstm_tokenizer, int(cfg.get("max_len", 300)))
    with _LSTM_LOCK:
        raw = model_manager.lstm_fast.predict_proba(seq)

    conf = _normalize_conf(raw, threshold)
    latency_ms = (time.perf_counter() - start) * 1000
    if record:
        _record("lstm", latency_ms)
    return ModelPrediction(
        name="The Sequentialist",
        label="Positive" if raw >= threshold else "Negative",
        confidence=conf,
        latency_ms=latency_ms,
        reasoning=generate_reasoning("lstm", conf, latency_ms),
    )


def predict_bert(text: str, record: bool = True) -> ModelPrediction:
    start = time.perf_counter()
    if not model_manager.models_loaded["bert"]:
        raise RuntimeError("BERT model not loaded")
    tok, mdl, dev = model_manager.bert_tokenizer, model_manager.bert_model, model_manager.device
    threshold = model_manager.bert_threshold

    # Fast tokenizers are not safe to call from several threads at once, so tokenize under the lock too.
    with _BERT_LOCK, torch.inference_mode():
        inputs = tok(preprocess_for_bert(text), return_tensors="pt", truncation=True, padding=True, max_length=128)
        inputs = {k: v.to(dev) for k, v in inputs.items()}
        logits = mdl(**inputs).logits
    prob_pos = float(torch.softmax(logits, dim=-1)[0, 1].cpu())

    conf = _normalize_conf(prob_pos, threshold)
    latency_ms = (time.perf_counter() - start) * 1000
    if record:
        _record("bert", latency_ms)
    return ModelPrediction(
        name="The Contextualist",
        label="Positive" if prob_pos >= threshold else "Negative",
        confidence=conf,
        latency_ms=latency_ms,
        reasoning=generate_reasoning("bert", conf, latency_ms),
    )
