"""Evaluate the three shipped models on IMDb and on other kinds of text.

Uses the same preprocessing and decision thresholds as the running service
(ml_service/app), so the numbers describe what the app actually does.

    python scripts/evaluate_imdb.py --split test --out results/imdb_test.json
    python scripts/evaluate_imdb.py --dataset yelp --limit 2000 --out results/yelp_test_2000.json

The models were trained on IMDb movie reviews only; the other datasets show how
well that carries over to restaurant reviews, product reviews and tweets.
Parquet files are downloaded from the Hugging Face Hub on first use.
"""

from __future__ import annotations

import argparse
import json
import os
import pickle
import sys
import time
from pathlib import Path

# Same backend as the model service (ml_service/main.py).
os.environ.setdefault("KERAS_BACKEND", "torch")

import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
# Where the model files are read from; --models-root points it at retrained candidates.
MODELS = ROOT
sys.path.insert(0, str(ROOT / "ml_service"))

from app.utils.preprocessing import (  # noqa: E402
    preprocess_for_bert,
    preprocess_for_lstm,
    preprocess_for_tfidf,
)

# name: (Hub repo, parquet path, description). Labels end up as 0 = negative, 1 = positive.
DATASETS = {
    "imdb": ("stanfordnlp/imdb", "plain_text/{split}-00000-of-00001.parquet", "stanfordnlp/imdb (Maas et al., 2011)"),
    "yelp": (
        "fancyzhx/yelp_polarity",
        "plain_text/{split}-00000-of-00001.parquet",
        "fancyzhx/yelp_polarity (Zhang et al., 2015): Yelp business reviews",
    ),
    "amazon": (
        "fancyzhx/amazon_polarity",
        "amazon_polarity/{split}-00000-of-00001.parquet",
        "fancyzhx/amazon_polarity (Zhang et al., 2015): Amazon product reviews, title + body",
    ),
    "tweets": (
        "cardiffnlp/tweet_eval",
        "sentiment/{split}-00000-of-00001.parquet",
        "cardiffnlp/tweet_eval sentiment (SemEval-2017): tweets, neutral ones dropped",
    ),
}

SHARDED = {("amazon", "train"): "amazon_polarity/train-00000-of-00004.parquet"}


def load_dataset(name: str, split: str):
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    repo, pattern, _ = DATASETS[name]
    # Amazon's train split comes in four shards; the first (900,000 reviews) is plenty.
    filename = SHARDED.get((name, split), pattern.format(split=split))
    table = pq.read_table(hf_hub_download(repo, filename, repo_type="dataset"))
    labels = np.asarray(table.column("label").to_pylist())
    if name == "amazon":
        titles, bodies = table.column("title").to_pylist(), table.column("content").to_pylist()
        texts = [f"{t}. {b}" if t else b for t, b in zip(titles, bodies, strict=True)]
    else:
        texts = table.column("text").to_pylist()
    if name == "tweets":  # 0 negative, 1 neutral, 2 positive; the models are binary
        keep = labels != 1
        texts = [t for t, k in zip(texts, keep, strict=True) if k]
        labels = (labels[keep] == 2).astype(int)
    return texts, labels


def load_imdb(split: str):
    return load_dataset("imdb", split)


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


def lr_threshold() -> float:
    info = MODELS / "models_ml" / "training.json"
    return float(json.loads(info.read_text(encoding="utf-8")).get("threshold", 0.5)) if info.exists() else 0.5


def lstm_threshold() -> float:
    with open(MODELS / "data" / "config.pkl", "rb") as f:
        return float(pickle.load(f).get("best_threshold", 0.5))


def bert_threshold() -> float:
    with open(MODELS / "models_bert" / "tuned" / "threshold.pkl", "rb") as f:
        return float(pickle.load(f).get("threshold", 0.5))


THRESHOLDS = {"lr": lr_threshold, "lstm": lstm_threshold, "bert": bert_threshold}


def eval_lr(texts):
    import joblib

    vec = joblib.load(MODELS / "models_ml" / "tfidf_vectorizer.pkl")
    model = joblib.load(MODELS / "models_ml" / "sentiment_model.pkl")
    if not hasattr(model, "multi_class"):
        model.multi_class = "ovr"
    cleaned = [preprocess_for_tfidf(t) for t in texts]
    prob_pos = model.predict_proba(vec.transform(cleaned))[:, 1]
    return prob_pos, lr_threshold()


def eval_lstm(texts, batch_size: int = 256):
    import keras

    with open(MODELS / "data" / "tokenizer.pkl", "rb") as f:
        tokenizer = pickle.load(f)
    with open(MODELS / "data" / "config.pkl", "rb") as f:
        cfg = pickle.load(f)
    max_len = int(cfg.get("max_len", 300))
    threshold = float(cfg.get("best_threshold", 0.5))
    model = keras.saving.load_model(MODELS / "models_lstm" / "best_lstm_model.keras", compile=False)

    seqs = tokenizer.texts_to_sequences([preprocess_for_lstm(t) for t in texts])
    x = np.zeros((len(seqs), max_len), dtype="int32")
    for i, s in enumerate(seqs):
        s = s[:max_len]
        x[i, : len(s)] = s
    prob_pos = model.predict(x, batch_size=batch_size, verbose=0).reshape(-1)
    return prob_pos, threshold


def eval_bert(texts, batch_size: int = 64):
    import torch
    from transformers import BertForSequenceClassification, BertTokenizerFast

    bert_dir = MODELS / "models_bert" / "tuned"
    tok = BertTokenizerFast.from_pretrained(bert_dir, local_files_only=True)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = BertForSequenceClassification.from_pretrained(bert_dir, local_files_only=True).to(device).eval()
    with open(bert_dir / "threshold.pkl", "rb") as f:
        threshold = float(pickle.load(f).get("threshold", 0.5))

    probs = []
    cleaned = [preprocess_for_bert(t) for t in texts]
    with torch.inference_mode():
        for i in range(0, len(cleaned), batch_size):
            enc = tok(cleaned[i : i + batch_size], return_tensors="pt", truncation=True, padding=True, max_length=128)
            logits = model(**{k: v.to(device) for k, v in enc.items()}).logits
            probs.append(torch.softmax(logits, dim=-1)[:, 1].cpu().numpy())
    prob_pos = np.concatenate(probs)
    return prob_pos, threshold


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", default="imdb", choices=sorted(DATASETS))
    ap.add_argument("--split", default="test", choices=["train", "test"])
    ap.add_argument("--models", default="lr,lstm,bert")
    ap.add_argument("--limit", type=int, default=0, help="evaluate only the first N reviews (0 = all)")
    ap.add_argument("--out", default="")
    ap.add_argument("--models-root", default="", help="folder laid out like the repo (models_ml/, data/, ...)")
    ap.add_argument("--parquet", default="", help="evaluate a parquet file (text, label, domain) instead")
    ap.add_argument("--save-probs", default="", help="folder to write each model's probabilities to")
    ap.add_argument("--probs", default="", help="folder of saved probabilities to use instead of running models")
    args = ap.parse_args()
    global MODELS
    if args.models_root:
        MODELS = Path(args.models_root).resolve()

    if args.parquet:
        import pyarrow.parquet as pq

        table = pq.read_table(args.parquet)
        texts, labels = table.column("text").to_pylist(), np.asarray(table.column("label").to_pylist())
        tag = Path(args.parquet).stem
    else:
        texts, labels = load_dataset(args.dataset, args.split)
        tag = f"{args.dataset}_{args.split}" + (f"_{args.limit}" if args.limit else "")
    if args.limit:  # some files are sorted by label, so sample at random (seeded)
        idx = np.random.default_rng(0).permutation(len(texts))[: args.limit]
        texts, labels = [texts[i] for i in idx], labels[idx]

    report = {
        "dataset": args.parquet and Path(args.parquet).name or DATASETS[args.dataset][2],
        "split": args.split,
        "n_reviews": len(texts),
        "sampled": bool(args.limit),
        # Accuracy of always guessing the larger class, for comparison on unbalanced sets.
        "majority_class_accuracy": round(float(max(labels.mean(), 1 - labels.mean())), 4),
        "keras_backend": os.environ["KERAS_BACKEND"],
        "models_root": "." if MODELS == ROOT else MODELS.name,
        "models": {},
    }
    preds = {}
    for name in args.models.split(","):
        fn = {"lr": eval_lr, "lstm": eval_lstm, "bert": eval_bert}[name]
        t0 = time.perf_counter()
        saved = Path(args.probs) / f"{tag}_{name}.npy" if args.probs else None
        reused = bool(saved and saved.exists())
        if reused:  # probabilities computed earlier (e.g. on a GPU); only the threshold is applied here
            prob_pos, threshold = np.load(saved), THRESHOLDS[name]()
            assert len(prob_pos) == len(texts), saved
        else:
            prob_pos, threshold = fn(texts)
        if args.save_probs:
            Path(args.save_probs).mkdir(parents=True, exist_ok=True)
            np.save(Path(args.save_probs) / f"{tag}_{name}.npy", np.asarray(prob_pos, dtype="float32"))
        y_pred = (np.asarray(prob_pos) >= threshold).astype(int)
        preds[name] = y_pred
        m = metrics(labels, y_pred)
        m["threshold"] = round(threshold, 4)
        if reused:
            m["probabilities"] = "saved"
        else:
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
