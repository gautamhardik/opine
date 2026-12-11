"""Choose each model's decision threshold on the validation set and (optionally) install it.

    python scripts/evaluate_imdb.py --parquet <data>/val.parquet --save-probs <probs>
    python scripts/tune_thresholds.py --data <data> --probs <probs> [--install]

The rule (train_lr.best_threshold): the threshold in 0.05-0.95 with the best mean
per-domain balanced accuracy. Balanced accuracy averages the recall on each class,
so the choice does not follow how unbalanced each validation split happens to be.
--install writes the thresholds where the service reads them: models_ml/training.json
("threshold"), data/config.pkl ("best_threshold") and models_bert/tuned/threshold.pkl.
"""

from __future__ import annotations

import argparse
import json
import pickle
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from train_lr import balanced_accuracy, best_threshold, domain_accuracy, load  # noqa: E402

CURRENT = {
    "lr": lambda: json.loads((ROOT / "models_ml" / "training.json").read_text(encoding="utf-8")).get("threshold", 0.5),
    "lstm": lambda: pickle.load(open(ROOT / "data" / "config.pkl", "rb"))["best_threshold"],
    "bert": lambda: pickle.load(open(ROOT / "models_bert" / "tuned" / "threshold.pkl", "rb"))["threshold"],
}


def summary(probs, y, dom, thr) -> dict:
    pred = (probs >= thr).astype(int)
    bal = {d: round(balanced_accuracy(y[dom == d], pred[dom == d]), 4) for d in sorted(set(dom))}
    return {
        "threshold": thr,
        "balanced": bal,
        "balanced_mean": round(float(np.mean(list(bal.values()))), 4),
        "accuracy": domain_accuracy(y, pred, dom),
    }


def install(name: str, thr: float) -> None:
    if name == "lr":
        path = ROOT / "models_ml" / "training.json"
        info = json.loads(path.read_text(encoding="utf-8"))
        info["threshold"] = thr
        info["threshold_rule"] = "best mean per-domain balanced accuracy on validation (scripts/tune_thresholds.py)"
        path.write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    elif name == "lstm":
        path = ROOT / "data" / "config.pkl"
        cfg = pickle.load(open(path, "rb"))
        cfg["best_threshold"] = thr
        with open(path, "wb") as f:
            pickle.dump(cfg, f)
        record(ROOT / "models_lstm" / "training.json", None, thr)
    else:
        path = ROOT / "models_bert" / "tuned" / "threshold.pkl"
        with open(path, "wb") as f:
            pickle.dump({"threshold": thr}, f)
        record(ROOT / "models_bert" / "tuned" / "training_config.json", "multidomain", thr)


def record(path: Path, key: str | None, thr: float) -> None:
    info = json.loads(path.read_text(encoding="utf-8"))
    block = info[key] if key else info
    block["threshold"] = thr
    block["threshold_rule"] = "best mean per-domain balanced accuracy on validation (scripts/tune_thresholds.py)"
    path.write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True, help="folder with val.parquet")
    ap.add_argument("--probs", required=True, help="folder with val_<model>.npy")
    ap.add_argument("--models", default="lr,lstm,bert")
    ap.add_argument("--install", action="store_true")
    ap.add_argument("--out", default="", help="write the comparison as JSON")
    args = ap.parse_args()

    _, y, dom = load(Path(args.data) / "val.parquet")
    report = {}
    for name in args.models.split(","):
        probs = np.load(Path(args.probs) / f"val_{name}.npy")
        assert len(probs) == len(y)
        old, new = float(CURRENT[name]()), best_threshold(probs, y, dom)
        report[name] = {"before": summary(probs, y, dom, old), "after": summary(probs, y, dom, new)}
        print(name, json.dumps(report[name]), flush=True)
        if args.install:
            install(name, new)
    if args.out:
        Path(args.out).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
