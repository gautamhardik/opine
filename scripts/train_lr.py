"""Train the Statistician: TF-IDF (1-2 grams) + logistic regression.

    python scripts/train_lr.py --data build/training --out build/candidate

Uses the service's own cleaning (preprocess_for_tfidf). C is picked on the
validation set by mean accuracy over the four domains; the decision threshold is
then picked by mean per-domain balanced accuracy (see best_threshold). Writes
models_ml/ under --out.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml_service"))

from app.utils.preprocessing import preprocess_for_tfidf  # noqa: E402


def load(path: Path):
    import pyarrow.parquet as pq

    t = pq.read_table(path)
    labels = np.asarray(t.column("label").to_pylist())
    return t.column("text").to_pylist(), labels, np.asarray(t.column("domain").to_pylist())


def domain_accuracy(y, pred, dom) -> dict:
    acc = {d: round(float((pred[dom == d] == y[dom == d]).mean()), 4) for d in sorted(set(dom))}
    acc["mean"] = round(float(np.mean(list(acc.values()))), 4)
    return acc


def balanced_accuracy(y, pred) -> float:
    """Mean of the recall on each class: not moved by how unbalanced a sample is."""
    recalls = [float((pred[y == c] == c).mean()) for c in (0, 1) if (y == c).any()]
    return float(np.mean(recalls))


def best_threshold(probs, y, dom):
    """Threshold with the best mean per-domain balanced accuracy on validation data.

    Plain accuracy would follow each validation split's class mix (TweetEval's
    validation split is 72% positive while its test split is 63% negative), so
    balanced accuracy is used to keep the choice independent of that mix.
    """
    grid = np.round(np.arange(0.05, 0.96, 0.01), 2)
    domains = sorted(set(dom))
    scores = [
        np.mean([balanced_accuracy(y[dom == d], (probs[dom == d] >= t).astype(int)) for d in domains]) for t in grid
    ]
    return float(grid[int(np.argmax(scores))])


def main() -> None:
    import joblib
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression

    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="build/training")
    ap.add_argument("--out", default="build/candidate")
    ap.add_argument("--max-features", type=int, default=400_000)
    args = ap.parse_args()
    data = Path(args.data)

    t0 = time.perf_counter()
    xt, yt, _ = load(data / "train.parquet")
    xv, yv, dv = load(data / "val.parquet")
    xt = [preprocess_for_tfidf(t) for t in xt]
    xv = [preprocess_for_tfidf(t) for t in xv]
    print(f"cleaned {len(xt)} + {len(xv)} texts in {time.perf_counter() - t0:.0f}s", flush=True)

    # Same settings as the original vectorizer, with a cap so the file stays a similar size.
    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_df=0.9, sublinear_tf=True, max_features=args.max_features)
    ft, fv = vec.fit_transform(xt), vec.transform(xv)
    print("features", ft.shape[1], flush=True)

    best = None
    for c in (0.5, 1.0, 2.0, 4.0, 8.0):
        model = LogisticRegression(C=c, max_iter=2000, random_state=42).fit(ft, yt)
        acc = domain_accuracy(yv, model.predict(fv), dv)
        print("C", c, json.dumps(acc), flush=True)
        if best is None or acc["mean"] > best[1]["mean"]:
            best = (c, acc, model)

    c, acc, model = best
    thr = best_threshold(model.predict_proba(fv)[:, 1], yv, dv)
    out = Path(args.out) / "models_ml"
    out.mkdir(parents=True, exist_ok=True)
    joblib.dump(vec, out / "tfidf_vectorizer.pkl")
    joblib.dump(model, out / "sentiment_model.pkl")
    info = {"C": c, "features": int(ft.shape[1]), "train_texts": len(xt), "val_accuracy": acc, "threshold": thr}
    (out / "training.json").write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    print("chose", json.dumps(info), f"total {time.perf_counter() - t0:.0f}s")


if __name__ == "__main__":
    main()
