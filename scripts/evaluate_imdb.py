"""Evaluate the three shipped models on the IMDb test set.

Uses the same preprocessing and decision thresholds as the running service
(ml_service/app), so the numbers describe what the app actually does.

    python scripts/evaluate_imdb.py --split test --out results/imdb_test.json

The IMDb parquet files are downloaded from the Hugging Face dataset
`stanfordnlp/imdb` (Maas et al., 2011) on first use.
"""

from __future__ import annotations

import argparse
import json
import os
import pickle
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml_service"))

from app.utils.preprocessing import (  # noqa: E402
    preprocess_for_bert,
    preprocess_for_lstm,
    preprocess_for_tfidf,
)


def load_imdb(split: str):
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    path = hf_hub_download(
        "stanfordnlp/imdb",
        f"plain_text/{split}-00000-of-00001.parquet",
        repo_type="dataset",
    )
    table = pq.read_table(path)
    return table.column("text").to_pylist(), np.asarray(table.column("label").to_pylist())


def metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    tp = int(((y_pred == 1) & (y_true == 1)).sum())
    tn = int(((y_pred == 0) & (y_true == 0)).sum())
    fp = int(((y_pred == 1) & (y_true == 0)).sum())
    fn = int(((y_pred == 0) & (y_true == 1)).sum())
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {
        "n": int(len(y_true)),
        "accuracy": round((tp + tn) / len(y_true), 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "confusion": {"tp": tp, "tn": tn, "fp": fp, "fn": fn},
    }


def eval_lr(texts):
    import joblib

    vec = joblib.load(ROOT / "models_ml" / "tfidf_vectorizer.pkl")
    model = joblib.load(ROOT / "models_ml" / "sentiment_model.pkl")
    if not hasattr(model, "multi_class"):
        model.multi_class = "ovr"
    cleaned = [preprocess_for_tfidf(t) for t in texts]
    prob_pos = model.predict_proba(vec.transform(cleaned))[:, 1]
    # The service labels by argmax, i.e. threshold 0.5.
    return (prob_pos >= 0.5).astype(int), 0.5


def eval_lstm(texts, batch_size: int = 256):
    import keras

    with open(ROOT / "data" / "tokenizer.pkl", "rb") as f:
        tokenizer = pickle.load(f)
    with open(ROOT / "data" / "config.pkl", "rb") as f:
        cfg = pickle.load(f)
    max_len = int(cfg.get("max_len", 300))
    threshold = float(cfg.get("best_threshold", 0.5))
    model = keras.saving.load_model(ROOT / "models_lstm" / "best_lstm_model.keras", compile=False)

    seqs = tokenizer.texts_to_sequences([preprocess_for_lstm(t) for t in texts])
    x = np.zeros((len(seqs), max_len), dtype="int32")
    for i, s in enumerate(seqs):
        s = s[:max_len]
        x[i, : len(s)] = s
    prob_pos = model.predict(x, batch_size=batch_size, verbose=0).reshape(-1)
    return (prob_pos >= threshold).astype(int), threshold


def eval_bert(texts, batch_size: int = 64):
    import torch
    from transformers import BertForSequenceClassification, BertTokenizerFast

    bert_dir = ROOT / "models_bert" / "tuned"
    tok = BertTokenizerFast.from_pretrained(bert_dir, local_files_only=True)
    model = BertForSequenceClassification.from_pretrained(bert_dir, local_files_only=True).eval()
    with open(bert_dir / "threshold.pkl", "rb") as f:
        threshold = float(pickle.load(f).get("threshold", 0.5))

    probs = []
    cleaned = [preprocess_for_bert(t) for t in texts]
    with torch.inference_mode():
        for i in range(0, len(cleaned), batch_size):
            enc = tok(cleaned[i : i + batch_size], return_tensors="pt", truncation=True, padding=True, max_length=128)
            logits = model(**enc).logits
            probs.append(torch.softmax(logits, dim=-1)[:, 1].numpy())
    prob_pos = np.concatenate(probs)
    return (prob_pos >= threshold).astype(int), threshold


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="test", choices=["train", "test"])
    ap.add_argument("--models", default="lr,lstm,bert")
    ap.add_argument("--limit", type=int, default=0, help="evaluate only the first N reviews (0 = all)")
    ap.add_argument("--out", default="")
    args = ap.parse_args()

    texts, labels = load_imdb(args.split)
    if args.limit:  # the files are sorted by label, so sample both classes
        idx = np.random.default_rng(0).permutation(len(texts))[: args.limit]
        texts, labels = [texts[i] for i in idx], labels[idx]

    report = {
        "dataset": "stanfordnlp/imdb (Maas et al., 2011)",
        "split": args.split,
        "n_reviews": len(texts),
        "keras_backend": os.environ.get("KERAS_BACKEND", "tensorflow"),
        "models": {},
    }
    preds = {}
    for name in args.models.split(","):
        fn = {"lr": eval_lr, "lstm": eval_lstm, "bert": eval_bert}[name]
        t0 = time.perf_counter()
        y_pred, threshold = fn(texts)
        preds[name] = y_pred
        m = metrics(labels, y_pred)
        m["threshold"] = round(threshold, 4)
        m["seconds"] = round(time.perf_counter() - t0, 1)
        report["models"][name] = m
        print(name, json.dumps(m), flush=True)

    if len(preds) == 3:
        votes = preds["lr"] + preds["lstm"] + preds["bert"]
        majority = (votes >= 2).astype(int)
        report["majority_vote"] = metrics(labels, majority)
        report["all_three_agree"] = round(float(((votes == 0) | (votes == 3)).mean()), 4)
        print("majority", json.dumps(report["majority_vote"]), flush=True)

    if args.out:
        out = ROOT / args.out
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print("wrote", out)


if __name__ == "__main__":
    main()
