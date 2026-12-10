"""Fine-tune the Contextualist further on reviews from several domains.

    python scripts/train_bert.py --data build/training --out build/candidate --per-domain 4000

Starts from the shipped IMDb checkpoint (models_bert/tuned, bert-base-uncased)
and trains one more pass on a balanced sample of each domain's training texts,
so it keeps what it learned on films while seeing restaurants, products and
tweets. Runs on CPU; batches are grouped by length to cut padding. The decision
threshold is picked on the validation set by mean accuracy over the domains.
Writes models_bert/tuned/ under --out.
"""

from __future__ import annotations

import argparse
import json
import pickle
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import torch
import transformers

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml_service"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from train_lr import best_threshold, domain_accuracy, load  # noqa: E402

from app.utils.preprocessing import preprocess_for_bert  # noqa: E402

MAX_LEN = 128


def sample(texts, labels, domains, per_domain, rng):
    keep = []
    for d in sorted(set(domains)):
        idx = np.flatnonzero(domains == d)
        keep.append(rng.permutation(idx)[:per_domain])  # train.parquet is balanced per domain
    keep = np.concatenate(keep)
    return [texts[i] for i in keep], labels[keep], domains[keep]


def length_batches(lengths, batch_size, rng=None):
    order = np.argsort(lengths, kind="stable")
    if rng is not None:
        order = np.lexsort((rng.random(len(lengths)), np.asarray(lengths) // 8))
    chunks = [order[i : i + batch_size] for i in range(0, len(order), batch_size)]
    if rng is not None:
        rng.shuffle(chunks)
    return chunks


DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


def padded(tok, enc, idx):
    batch = tok.pad({"input_ids": [enc["input_ids"][i] for i in idx]}, return_tensors="pt")
    return {k: v.to(DEVICE) for k, v in batch.items()}


@torch.inference_mode()
def predict(model, tok, texts, batch_size=64):
    model.eval()
    enc = tok(texts, truncation=True, max_length=MAX_LEN)
    lengths = [len(x) for x in enc["input_ids"]]
    probs = np.zeros(len(texts), dtype=np.float32)
    for idx in length_batches(lengths, batch_size):
        logits = model(**padded(tok, enc, idx)).logits.float()
        probs[idx] = torch.softmax(logits, dim=-1)[:, 1].cpu().numpy()
    return probs


def main() -> None:
    from transformers import BertForSequenceClassification, BertTokenizerFast, get_linear_schedule_with_warmup

    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="build/training")
    ap.add_argument("--out", default="build/candidate")
    ap.add_argument("--per-domain", type=int, default=4000)
    ap.add_argument("--batch-size", type=int, default=16)
    ap.add_argument("--lr", type=float, default=2e-5)
    ap.add_argument("--epochs", type=int, default=1)
    ap.add_argument("--max-steps", type=int, default=0, help="stop early (timing runs)")
    args = ap.parse_args()
    torch.manual_seed(0)
    rng = np.random.default_rng(0)
    t0 = time.perf_counter()

    src = ROOT / "models_bert" / "tuned"
    tok = BertTokenizerFast.from_pretrained(src, local_files_only=True)
    model = BertForSequenceClassification.from_pretrained(src, local_files_only=True).to(DEVICE)
    # Mixed precision on a GPU; plain float32 on CPU.
    use_amp = DEVICE.type == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)
    print("device", DEVICE, torch.cuda.get_device_name(0) if use_amp else "", flush=True)

    xt, yt, dt = load(Path(args.data) / "train.parquet")
    xt, yt, dt = sample(xt, yt, dt, args.per_domain, rng)
    xv, yv, dv = load(Path(args.data) / "val.parquet")
    xt = [preprocess_for_bert(t) for t in xt]
    xv = [preprocess_for_bert(t) for t in xv]
    enc = tok(xt, truncation=True, max_length=MAX_LEN)
    lengths = [len(x) for x in enc["input_ids"]]
    per_epoch = len(length_batches(lengths, args.batch_size))
    steps = per_epoch * args.epochs if not args.max_steps else min(args.max_steps, per_epoch * args.epochs)
    print(f"{len(xt)} texts, {args.epochs} epoch(s), {steps} steps", flush=True)

    no_decay = ("bias", "LayerNorm.weight")
    groups = [
        {"params": [p for n, p in model.named_parameters() if not any(k in n for k in no_decay)], "weight_decay": 0.01},
        {"params": [p for n, p in model.named_parameters() if any(k in n for k in no_decay)], "weight_decay": 0.0},
    ]
    opt = torch.optim.AdamW(groups, lr=args.lr)
    sched = get_linear_schedule_with_warmup(opt, int(0.1 * steps), steps)

    step, running, best = 0, 0.0, None
    for epoch in range(1, args.epochs + 1):
        model.train()
        for idx in length_batches(lengths, args.batch_size, rng):
            if step >= steps:
                break
            step += 1
            with torch.autocast(DEVICE.type, dtype=torch.float16, enabled=use_amp):
                out = model(**padded(tok, enc, idx), labels=torch.as_tensor(yt[idx], dtype=torch.long, device=DEVICE))
            scaler.scale(out.loss).backward()
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(opt)
            scaler.update()
            sched.step()
            opt.zero_grad()
            running += out.loss.item()
            if step % 50 == 0 or step == steps:
                elapsed = time.perf_counter() - t0
                print(
                    f"step {step}/{steps} loss {running / 50:.4f} {elapsed:.0f}s "
                    f"(~{elapsed / step * (steps - step) / 60:.0f} min left)",
                    flush=True,
                )
                running = 0.0
        # Keep the epoch that does best on validation (mean accuracy over the domains).
        probs = predict(model, tok, xv)
        thr = best_threshold(probs, yv, dv)
        acc = domain_accuracy(yv, (probs >= thr).astype(int), dv)
        print("epoch", epoch, "val", thr, json.dumps(acc), flush=True)
        if best is None or acc["mean"] > best[2]["mean"]:
            best = (epoch, thr, acc, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()})
    best_epoch, thr, acc, state = best
    model.load_state_dict(state)
    print("val", thr, json.dumps(acc), "epoch", best_epoch, flush=True)

    out = Path(args.out) / "models_bert" / "tuned"
    out.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out)
    tok.save_pretrained(out)
    with open(out / "threshold.pkl", "wb") as f:
        pickle.dump({"threshold": thr}, f)
    old = json.loads((src / "training_config.json").read_text(encoding="utf-8"))
    # The earlier IMDb-only fine-tune's settings and scores describe the starting
    # checkpoint, not this model; keep them under their own key.
    earlier = old.get("imdb_finetune") or {k: v for k, v in old.items() if k != "multidomain"}
    cfg = {"imdb_finetune": earlier}
    cfg["multidomain"] = {
        "start": "IMDb checkpoint (imdb_finetune above)",
        "torch": torch.__version__,
        "transformers": transformers.__version__,
        "texts": len(xt),
        "per_domain": args.per_domain,
        "steps": steps,
        "epochs": args.epochs,
        "best_epoch": best_epoch,
        "device": str(DEVICE),
        "lr": args.lr,
        "batch": args.batch_size,
        "max_len": MAX_LEN,
        "threshold": thr,
        "val_accuracy": acc,
    }
    (out / "training_config.json").write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
    for extra in ("special_tokens_map.json",):
        if (src / extra).exists() and not (out / extra).exists():
            shutil.copy(src / extra, out / extra)
    print(f"done in {time.perf_counter() - t0:.0f}s")


if __name__ == "__main__":
    main()
