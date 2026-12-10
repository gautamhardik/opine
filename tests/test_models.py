"""End-to-end checks with the real model files (skipped when they are not pulled from Git LFS)."""

import pytest

from conftest import requires_models

pytestmark = requires_models


@pytest.fixture(scope="module")
def loaded():
    from app.api import routes
    from app.services.model_loader import model_manager

    model_manager.load_all_models()
    assert all(model_manager.models_loaded.values()), model_manager.load_errors
    yield model_manager
    # Leave the shared manager as other test modules expect to find it.
    model_manager.__init__()
    routes._static_model_facts.cache_clear()


POSITIVE = "An absolute delight from start to finish. Brilliant acting, a moving story and a wonderful score."
NEGATIVE = "A tedious, badly acted mess. The plot made no sense and I was bored the whole time. Avoid it."


@pytest.mark.parametrize("name", ["predict_lr", "predict_lstm", "predict_bert"])
def test_clear_reviews_are_classified(loaded, name):
    from app.services import predictor

    fn = getattr(predictor, name)
    pos, neg = fn(POSITIVE), fn(NEGATIVE)
    assert pos.label == "Positive" and neg.label == "Negative"
    assert 0.5 <= pos.confidence <= 1.0 and 0.5 <= neg.confidence <= 1.0


def test_lr_explains_with_words(loaded):
    from app.services.predictor import predict_lr

    out = predict_lr(POSITIVE)
    assert out.top_positive_words and all(isinstance(w, str) for w in out.top_positive_words)


def test_fast_lstm_matches_keras(loaded):
    import numpy as np
    import torch

    from app.utils.preprocessing import text_to_sequence

    texts = [POSITIVE, NEGATIVE, "", "!!!", "zzzzqqq unknownword", "bad " * 400]
    max_len = loaded.lstm_config["max_len"]
    seqs = np.vstack([text_to_sequence(t, loaded.lstm_tokenizer, max_len) for t in texts])
    with torch.inference_mode():
        keras_out = np.asarray(loaded.lstm_model(seqs, training=False).detach().cpu()).reshape(-1)
    fast_out = np.array([loaded.lstm_fast.predict_proba(s[None, :]) for s in seqs])
    np.testing.assert_allclose(fast_out, keras_out, atol=1e-5)


def test_metrics_include_live_model_facts(loaded):
    from fastapi.testclient import TestClient

    from main import app

    with TestClient(app) as c:
        c.post("/api/v1/predict", json={"text": POSITIVE})
        rows = {r["modelKey"]: r for r in c.get("/api/v1/metrics").json()}
    assert rows["lr"]["params"] == 400_001
    assert rows["lstm"]["params"] == 6_498_945
    assert rows["bert"]["params"] > 100_000_000
    assert all(r["loaded"] and r["inferenceMs"] is not None for r in rows.values())


def test_curly_apostrophes_read_like_straight_ones(loaded):
    from app.services.predictor import predict_lr, predict_lstm

    for fn in (predict_lr, predict_lstm):
        straight = fn("I didn't like it, boring and slow.", record=False)
        curly = fn("I didn’t like it, boring and slow.", record=False)
        assert (curly.label, round(curly.confidence, 6)) == (straight.label, round(straight.confidence, 6))


def test_unknown_words_are_detected(loaded):
    from app.services.predictor import has_known_words

    assert has_known_words(POSITIVE)
    for text in ("!!!!!!!!!!", "😀😀😀", "日本語の映画"):
        assert not has_known_words(text), text


def test_serving_matches_evaluation_script(loaded):
    """The published numbers come from scripts/evaluate_imdb.py; serving must label the same way."""
    import sys

    from conftest import ROOT

    sys.path.insert(0, str(ROOT / "scripts"))
    import evaluate_imdb

    from app.services import predictor

    texts = [
        POSITIVE,
        NEGATIVE,
        "Not bad at all, though the middle drags.",
        "I wanted to love it. I didn’t.",
        "<br />Great cast, terrible script, and an ending that made no sense.",
        "A quiet, patient film that rewards attention.",
    ]
    for eval_fn, serve_fn in (
        (evaluate_imdb.eval_lr, predictor.predict_lr),
        (evaluate_imdb.eval_lstm, predictor.predict_lstm),
        (evaluate_imdb.eval_bert, predictor.predict_bert),
    ):
        probs, threshold = eval_fn(texts)
        expected = [int(p >= threshold) for p in probs]
        served = [int(serve_fn(t, record=False).label == "Positive") for t in texts]
        assert served == list(expected), serve_fn.__name__


def test_served_thresholds_match_the_evaluation_reports(loaded):
    import json

    from app.api import routes

    with open(routes.settings.RESULTS_PATH, encoding="utf-8") as f:
        report = json.load(f)["models"]
    assert abs(loaded.lr_threshold - report["lr"]["threshold"]) < 1e-9
    assert abs(loaded.lstm_config["best_threshold"] - report["lstm"]["threshold"]) < 1e-9
    assert abs(loaded.bert_threshold - report["bert"]["threshold"]) < 1e-9
