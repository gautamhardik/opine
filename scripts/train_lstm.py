"""Train the Sequentialist: embedding -> bidirectional LSTM -> dense.

    python scripts/train_lstm.py --data build/training --out build/candidate

Same architecture as the shipped Keras model (vocabulary 50,000, 128-dim
embedding, spatial dropout 0.2, Bi-LSTM 64 units, dropout 0.5, sigmoid output,
300 tokens, post-padding with masking). Training runs in plain PyTorch on
packed sequences, which is much faster on CPU than a masked Keras LSTM; the
weights are then copied into a Keras model so the service loads it unchanged.
Writes models_lstm/best_lstm_model.keras and data/{tokenizer,config}.pkl under --out.
"""

from __future__ import annotations

import argparse
import json
import os
import pickle
import sys
import time
from pathlib import Path

os.environ.setdefault("KERAS_BACKEND", "torch")

import numpy as np  # noqa: E402
import torch  # noqa: E402
from torch import nn  # noqa: E402
from torch.nn.utils.rnn import pack_padded_sequence  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml_service"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from train_lr import domain_accuracy, load  # noqa: E402

from app.utils.preprocessing import preprocess_for_lstm  # noqa: E402

VOCAB, EMB, UNITS, MAX_LEN = 50_000, 128, 64, 300


class BiLSTM(nn.Module):
    def __init__(self):
        super().__init__()
        self.embedding = nn.Embedding(VOCAB, EMB, padding_idx=0)
        nn.init.uniform_(self.embedding.weight, -0.05, 0.05)
        self.spatial = nn.Dropout1d(0.2)  # drops whole embedding channels, like SpatialDropout1D
        self.lstm = nn.LSTM(EMB, UNITS, batch_first=True, bidirectional=True)
        # Keras' unit_forget_bias: forget-gate bias starts at 1.
        for name, p in self.lstm.named_parameters():
            if name.startswith("bias_ih"):
                p.data.zero_()
                p.data[UNITS : 2 * UNITS] = 1.0
            elif name.startswith("bias_hh"):
                p.data.zero_()
        self.dropout = nn.Dropout(0.5)
        self.dense = nn.Linear(2 * UNITS, 1)

    def forward(self, tokens, lengths):
        x = self.embedding(tokens)  # (B, T, E)
        x = self.spatial(x.transpose(1, 2)).transpose(1, 2)
        packed = pack_padded_sequence(x, lengths.cpu(), batch_first=True, enforce_sorted=False)
        _, (h, _) = self.lstm(packed)
        return self.dense(self.dropout(torch.cat([h[0], h[1]], dim=-1))).squeeze(-1)


def encode(tokenizer, texts):
    seqs = tokenizer.texts_to_sequences(texts)
    # An empty text keeps one padding step so packing works; the service treats it the same way.
    return [np.asarray(s[:MAX_LEN] or [0], dtype=np.int64) for s in seqs]


def batches(seqs, labels, batch_size, rng=None):
    """Length-bucketed batches: sort by length, cut into batches, shuffle the batch order."""
    order = np.argsort([len(s) for s in seqs], kind="stable")
    if rng is not None:  # add noise inside buckets so batches differ between epochs
        noise = rng.integers(0, 8, len(seqs))
        order = np.lexsort((noise, [len(s) // 8 for s in seqs]))
    chunks = [order[i : i + batch_size] for i in range(0, len(order), batch_size)]
    if rng is not None:
        rng.shuffle(chunks)
    for idx in chunks:
        lengths = torch.as_tensor([len(seqs[i]) for i in idx])
        tokens = torch.zeros(len(idx), int(lengths.max()), dtype=torch.long)
        for row, i in enumerate(idx):
            tokens[row, : len(seqs[i])] = torch.from_numpy(seqs[i])
        yield idx, tokens, lengths, torch.as_tensor(labels[idx], dtype=torch.float32)


@torch.inference_mode()
def predict(model, seqs):
    model.eval()
    probs = np.zeros(len(seqs), dtype=np.float32)
    for idx, tokens, lengths, _ in batches(seqs, np.zeros(len(seqs)), 512):
        probs[idx] = torch.sigmoid(model(tokens, lengths)).numpy()
    return probs


def best_threshold(probs, y, dom):
    grid = np.round(np.arange(0.05, 0.96, 0.01), 2)
    scores = [domain_accuracy(y, (probs >= t).astype(int), dom)["mean"] for t in grid]
    return float(grid[int(np.argmax(scores))])


def to_keras(model):
    import keras

    km = keras.Sequential(
        [
            keras.Input((MAX_LEN,), dtype="int32"),
            keras.layers.Embedding(VOCAB, EMB, mask_zero=True),
            keras.layers.SpatialDropout1D(0.2),
            keras.layers.Bidirectional(keras.layers.LSTM(UNITS)),
            keras.layers.Dropout(0.5),
            keras.layers.Dense(1, activation="sigmoid"),
        ]
    )
    layers = {type(layer).__name__: layer for layer in km.layers}
    sd = {k: v.detach().numpy() for k, v in model.state_dict().items()}
    layers["Embedding"].set_weights([sd["embedding.weight"]])
    bi = layers["Bidirectional"]
    weights = []
    for suffix in ("", "_reverse"):  # forward layer first, then backward
        weights += [
            sd[f"lstm.weight_ih_l0{suffix}"].T,
            sd[f"lstm.weight_hh_l0{suffix}"].T,
            sd[f"lstm.bias_ih_l0{suffix}"] + sd[f"lstm.bias_hh_l0{suffix}"],
        ]
    bi.set_weights(weights)
    layers["Dense"].set_weights([sd["dense.weight"].T, sd["dense.bias"]])
    return km


def main() -> None:
    from keras.src.legacy.preprocessing.text import Tokenizer

    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="build/training")
    ap.add_argument("--out", default="build/candidate")
    ap.add_argument("--epochs", type=int, default=6)
    ap.add_argument("--batch-size", type=int, default=128)
    ap.add_argument("--patience", type=int, default=2)
    ap.add_argument("--limit", type=int, default=0, help="train on the first N texts only (smoke test)")
    args = ap.parse_args()
    torch.manual_seed(0)
    rng = np.random.default_rng(0)
    t0 = time.perf_counter()

    xt, yt, _ = load(Path(args.data) / "train.parquet")
    if args.limit:
        xt, yt = xt[: args.limit], yt[: args.limit]
    xv, yv, dv = load(Path(args.data) / "val.parquet")
    xt = [preprocess_for_lstm(t) for t in xt]
    xv = [preprocess_for_lstm(t) for t in xv]
    tokenizer = Tokenizer(num_words=VOCAB)  # same settings as the shipped tokenizer
    tokenizer.fit_on_texts(xt)
    st, sv = encode(tokenizer, xt), encode(tokenizer, xv)
    print(f"encoded in {time.perf_counter() - t0:.0f}s; vocabulary {len(tokenizer.word_index)}", flush=True)

    model = BiLSTM()
    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    loss_fn = nn.BCEWithLogitsLoss()
    best, best_state, bad = -1.0, None, 0
    for epoch in range(1, args.epochs + 1):
        model.train()
        total, n = 0.0, 0
        for _, tokens, lengths, y in batches(st, yt, args.batch_size, rng):
            opt.zero_grad()
            loss = loss_fn(model(tokens, lengths), y)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            opt.step()
            total, n = total + loss.item() * len(y), n + len(y)
        probs = predict(model, sv)
        thr = best_threshold(probs, yv, dv)
        acc = domain_accuracy(yv, (probs >= thr).astype(int), dv)
        print(
            f"epoch {epoch} loss {total / n:.4f} threshold {thr} val {json.dumps(acc)} "
            f"({time.perf_counter() - t0:.0f}s)",
            flush=True,
        )
        if acc["mean"] > best:
            best, best_state, bad = acc["mean"], {k: v.clone() for k, v in model.state_dict().items()}, 0
            best_info = {"epoch": epoch, "threshold": thr, "val_accuracy": acc}
        else:
            bad += 1
            if bad >= args.patience:
                break

    model.load_state_dict(best_state)
    model.eval()
    km = to_keras(model)

    # The service runs this Keras model through lstm_torch.TorchBiLSTM; check it matches.
    from app.services.lstm_torch import TorchBiLSTM

    fast = TorchBiLSTM(km)
    ref = predict(model, sv[:200])
    for i in range(200):
        if sv[i].tolist() == [0]:  # empty text: the service skips the LSTM entirely
            continue
        padded = np.zeros((1, MAX_LEN), dtype="int32")
        padded[0, : len(sv[i])] = sv[i]
        assert abs(fast.predict_proba(padded) - ref[i]) < 1e-4, i

    out = Path(args.out)
    (out / "models_lstm").mkdir(parents=True, exist_ok=True)
    (out / "data").mkdir(parents=True, exist_ok=True)
    km.save(out / "models_lstm" / "best_lstm_model.keras")
    with open(out / "data" / "tokenizer.pkl", "wb") as f:
        pickle.dump(tokenizer, f)
    with open(out / "data" / "config.pkl", "wb") as f:
        pickle.dump({"max_len": MAX_LEN, "vocab_size": VOCAB, "best_threshold": best_info["threshold"]}, f)
    best_info["train_texts"] = len(xt)
    (out / "models_lstm" / "training.json").write_text(json.dumps(best_info, indent=2) + "\n", encoding="utf-8")
    print("chose", json.dumps(best_info), f"total {time.perf_counter() - t0:.0f}s")


if __name__ == "__main__":
    main()
