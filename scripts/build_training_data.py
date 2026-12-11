"""Build the multi-domain training and validation sets for the three models.

    python scripts/build_training_data.py --out build/training

Sources are the *train* splits of IMDb, Yelp polarity, Amazon polarity and
tweet_eval sentiment, so the test sets used by evaluate_imdb.py stay unseen.
Each domain contributes up to --per-domain training texts with both classes
equally represented, plus a separate validation set used only to pick decision
thresholds (tweets: tweet_eval's own validation split).

Writes train.parquet and val.parquet with columns text, label (0/1), domain.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from evaluate_imdb import load_dataset  # noqa: E402

DOMAINS = ("imdb", "yelp", "amazon", "tweets")


def balanced(labels: np.ndarray, idx: np.ndarray, n: int) -> np.ndarray:
    """Up to n indices from idx (already shuffled), half of each class where possible."""
    pos, neg = idx[labels[idx] == 1], idx[labels[idx] == 0]
    k = min(n // 2, len(pos), len(neg))
    return np.concatenate([pos[:k], neg[:k]])


def main() -> None:
    import pyarrow as pa
    import pyarrow.parquet as pq

    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="build/training")
    ap.add_argument("--per-domain", type=int, default=25000)
    ap.add_argument("--val-per-domain", type=int, default=2000)
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    rows = {"train": [], "val": []}
    summary = {}
    for d in DOMAINS:
        texts, labels = load_dataset(d, "train")
        idx = np.random.default_rng(0).permutation(len(texts))
        if d == "tweets":
            vt, vl = load_dataset(d, "validation")
            val = [(vt[i], int(vl[i])) for i in range(len(vt))]
            train_idx = balanced(labels, idx, args.per_domain)
        else:
            val_idx = balanced(labels, idx[: 4 * args.val_per_domain], args.val_per_domain)
            rest = np.setdiff1d(idx, val_idx, assume_unique=True)
            rest = rest[np.random.default_rng(1).permutation(len(rest))]
            train_idx = balanced(labels, rest, args.per_domain)
            val = [(texts[i], int(labels[i])) for i in val_idx]
        train = [(texts[i], int(labels[i])) for i in train_idx]
        rows["train"] += [(t, y, d) for t, y in train]
        rows["val"] += [(t, y, d) for t, y in val]
        summary[d] = {
            "train": len(train),
            "train_positive": sum(y for _, y in train),
            "val": len(val),
            "val_positive": sum(y for _, y in val),
        }
        print(d, summary[d], flush=True)

    for split, data in rows.items():
        order = np.random.default_rng(2).permutation(len(data))
        data = [data[i] for i in order]
        table = pa.table(
            {
                "text": [r[0] for r in data],
                "label": pa.array([r[1] for r in data], pa.int8()),
                "domain": [r[2] for r in data],
            }
        )
        pq.write_table(table, out / f"{split}.parquet")
    (out / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print("wrote", out)


if __name__ == "__main__":
    main()
