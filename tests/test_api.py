"""API contract tests. The models are replaced by stubs, so these run without the model files."""

import json
import os

import pytest
from fastapi.testclient import TestClient

from app.api import routes
from app.config import settings
from app.schemas.prediction import ModelPrediction
from app.services import predictor
from app.services.model_loader import model_manager
from main import app


def _stub(label: str, confidence: float = 0.9):
    def fn(text: str, record: bool = True):
        return ModelPrediction(name="stub", label=label, confidence=confidence, latency_ms=1.0, reasoning="stub")

    return fn


def _broken(text: str, record: bool = True):
    raise RuntimeError("boom")


@pytest.fixture
def client(monkeypatch):
    # Independent of whether another test module loaded the real models.
    monkeypatch.setattr(model_manager, "models_loaded", {"logistic_regression": False, "lstm": False, "bert": False})
    routes._static_model_facts.cache_clear()
    for history in predictor._LATENCIES.values():
        history.clear()
    monkeypatch.setattr(
        routes, "PREDICTORS", {"lr": _stub("Positive"), "lstm": _stub("Positive"), "bert": _stub("Negative")}
    )
    with TestClient(app) as c:
        yield c


def test_predict_majority_and_agreement(client):
    r = client.post("/api/v1/predict", json={"text": "A fine film with a weak ending."})
    assert r.status_code == 200
    body = r.json()
    assert body["overall"]["label"] == "Positive"
    assert body["overall"]["agreement"] == "2/3"
    assert body["overall"]["needs_human_review"] is True  # the models disagree
    assert set(body["models"]) == {"lr", "lstm", "bert"}


def test_predict_unanimous_positive_needs_no_review(client):
    r = client.post("/api/v1/predict", json={"text": "Wonderful.", "models": ["lr", "lstm"]})
    assert r.json()["overall"] == {"label": "Positive", "agreement": "2/2", "needs_human_review": False}


def test_predict_tie_is_mixed(client):
    r = client.post("/api/v1/predict", json={"text": "Hmm.", "models": ["lr", "bert"]})
    assert r.json()["overall"]["label"] == "Mixed / No Consensus"


def test_duplicate_models_run_once(client):
    r = client.post("/api/v1/predict", json={"text": "Good.", "models": ["lr", "lr"]})
    assert r.json()["overall"]["agreement"] == "1/1"


@pytest.mark.parametrize(
    "payload",
    [
        {"text": ""},
        {"text": "   "},
        {"text": "x" * (settings.MAX_TEXT_CHARS + 1)},
        {"text": 123},
        {"text": "ok", "models": []},
        {"text": "ok", "models": ["gpt"]},
        {"models": ["lr"]},
    ],
)
def test_invalid_requests_are_422(client, payload):
    assert client.post("/api/v1/predict", json=payload).status_code == 422


def test_longest_allowed_text_is_accepted(client):
    r = client.post("/api/v1/predict", json={"text": "y" * settings.MAX_TEXT_CHARS})
    assert r.status_code == 200


def test_failed_model_is_reported_not_fatal(client, monkeypatch):
    monkeypatch.setattr(routes, "PREDICTORS", {"lr": _stub("Negative"), "lstm": _broken, "bert": _broken})
    body = client.post("/api/v1/predict", json={"text": "Dull."}).json()
    assert body["overall"]["agreement"] == "1/1"
    assert {e["model"] for e in body["errors"]} == {"lstm", "bert"}
    assert "boom" not in json.dumps(body)  # internal errors are not leaked


def test_all_models_failing_is_503(client, monkeypatch):
    monkeypatch.setattr(routes, "PREDICTORS", {"lr": _broken, "lstm": _broken, "bert": _broken})
    assert client.post("/api/v1/predict", json={"text": "Dull."}).status_code == 503


def test_health_reports_degraded_without_models(client):
    body = client.get("/api/v1/health").json()
    assert body["status"] == "degraded"
    assert set(body["models_loaded"]) == {"logistic_regression", "lstm", "bert"}


def test_metrics_come_from_results_file(client, monkeypatch, tmp_path):
    report = {
        "dataset": "stanfordnlp/imdb",
        "split": "test",
        "models": {"lr": {"n": 10, "accuracy": 0.9, "precision": 0.8, "recall": 0.7, "f1": 0.75, "threshold": 0.5}},
    }
    path = tmp_path / "r.json"
    path.write_text(json.dumps(report), encoding="utf-8")
    monkeypatch.setattr(settings, "RESULTS_PATH", str(path))
    rows = client.get("/api/v1/metrics").json()
    assert rows == [
        {
            "modelKey": "lr",
            "modelName": "Logistic Regression",
            "accuracy": 90.0,
            "precision": 80.0,
            "recall": 70.0,
            "f1": 75.0,
            "threshold": 0.5,
            "evaluatedOn": "stanfordnlp/imdb test split, n=10",
            "inferenceMs": None,
            "loaded": False,
            "testSets": [
                {
                    "key": "films",
                    "label": "Film reviews (IMDb)",
                    "n": 10,
                    "baseline": 50.0,
                    "accuracy": 90.0,
                    "precision": 80.0,
                    "recall": 70.0,
                    "f1": 75.0,
                }
            ],
        }
    ]


def test_metrics_include_other_test_sets(client, monkeypatch, tmp_path):
    def report(acc):
        m = {"n": 20, "accuracy": acc, "precision": 0.5, "recall": 0.5, "f1": 0.5, "threshold": 0.5}
        return {"dataset": "x", "split": "test", "majority_class_accuracy": 0.64, "models": {"lr": m}}

    (tmp_path / "imdb_test.json").write_text(json.dumps(report(0.9)), encoding="utf-8")
    (tmp_path / "tweets_test_2000.json").write_text(json.dumps(report(0.7)), encoding="utf-8")
    (tmp_path / "yelp_test_2000.json").write_text("{not json", encoding="utf-8")
    monkeypatch.setattr(settings, "RESULTS_PATH", str(tmp_path / "imdb_test.json"))
    sets = client.get("/api/v1/metrics").json()[0]["testSets"]
    assert [(t["key"], t["accuracy"], t["baseline"]) for t in sets] == [("films", 90.0, 64.0), ("tweets", 70.0, 64.0)]


def test_metrics_missing_file_is_503(client, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "RESULTS_PATH", str(tmp_path / "missing.json"))
    assert client.get("/api/v1/metrics").status_code == 503


def test_no_public_docs(client):
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404


def test_committed_results_file_is_complete():
    with open(routes.settings.RESULTS_PATH, encoding="utf-8") as f:
        report = json.load(f)
    assert report["split"] == "test"
    for key in ("lr", "lstm", "bert"):
        m = report["models"][key]
        assert m["n"] == 25000
        c = m["confusion"]
        assert c["tp"] + c["tn"] + c["fp"] + c["fn"] == m["n"]
        assert abs(m["accuracy"] - (c["tp"] + c["tn"]) / m["n"]) < 1e-4


def test_committed_extra_results_are_complete_and_agree_on_thresholds():
    folder = os.path.dirname(routes.settings.RESULTS_PATH)
    with open(routes.settings.RESULTS_PATH, encoding="utf-8") as f:
        imdb = json.load(f)
    for _, _, name in routes.EXTRA_TEST_SETS:
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            report = json.load(f)
        assert report["split"] == "test", name
        for key in ("lr", "lstm", "bert"):
            m = report["models"][key]
            c = m["confusion"]
            assert m["n"] == 2000 == c["tp"] + c["tn"] + c["fp"] + c["fn"], name
            assert abs(m["accuracy"] - (c["tp"] + c["tn"]) / m["n"]) < 1e-4, name
            # Every report must come from the same models with the same thresholds.
            assert m["threshold"] == imdb["models"][key]["threshold"], (name, key)


@pytest.mark.parametrize(
    ("files", "expected"),
    [
        ({"/sys/fs/cgroup/cpu.max": "200000 100000\n"}, 2),
        ({"/sys/fs/cgroup/cpu.max": "max 100000\n"}, None),
        ({"/sys/fs/cgroup/cpu.max": "50000 100000\n"}, 1),
        ({"/sys/fs/cgroup/cpu/cpu.cfs_quota_us": "400000\n", "/sys/fs/cgroup/cpu/cpu.cfs_period_us": "100000\n"}, 4),
        ({"/sys/fs/cgroup/cpu/cpu.cfs_quota_us": "-1\n", "/sys/fs/cgroup/cpu/cpu.cfs_period_us": "100000\n"}, None),
        ({}, None),
    ],
)
def test_cpu_quota_reads_cgroup_limits(monkeypatch, files, expected):
    import io

    import main

    def fake_open(path, *args, **kwargs):
        if path not in files:
            raise FileNotFoundError(path)
        return io.StringIO(files[path])

    monkeypatch.setattr(main, "open", fake_open, raising=False)
    assert main._cpu_quota() == expected


def test_unanimous_confident_verdict_needs_no_review(client, monkeypatch):
    monkeypatch.setattr(routes, "PREDICTORS", {k: _stub("Negative") for k in ("lr", "lstm", "bert")})
    body = client.post("/api/v1/predict", json={"text": "Dull, long and badly acted."}).json()
    assert body["overall"] == {"label": "Negative", "agreement": "3/3", "needs_human_review": False}


def test_unsure_or_failed_model_needs_review(client, monkeypatch):
    monkeypatch.setattr(routes, "PREDICTORS", {"lr": _stub("Positive"), "lstm": _stub("Positive", 0.55)})
    r = client.post("/api/v1/predict", json={"text": "It was fine, I suppose.", "models": ["lr", "lstm"]})
    assert r.json()["overall"]["needs_human_review"] is True
    monkeypatch.setattr(routes, "PREDICTORS", {"lr": _stub("Positive"), "lstm": _broken})
    r = client.post("/api/v1/predict", json={"text": "It was fine, I suppose.", "models": ["lr", "lstm"]})
    assert r.json()["overall"] == {"label": "Positive", "agreement": "1/1", "needs_human_review": True}


def test_text_without_known_words_is_rejected(client, monkeypatch):
    monkeypatch.setattr(routes, "has_known_words", lambda text: False)
    r = client.post("/api/v1/predict", json={"text": "!!!!!!!!!!"})
    assert r.status_code == 422
    assert r.json()["detail"] == "no_known_words"


def test_validation_errors_do_not_echo_the_text(client):
    long_text = "word " * 1200
    r = client.post("/api/v1/predict", json={"text": long_text})
    assert r.status_code == 422
    assert "word word" not in r.text
    # A lone surrogate escape is valid JSON but not valid text; it must not crash the error handler.
    r = client.post(
        "/api/v1/predict", content=b'{"text": "bad \ud800 movie review"}', headers={"content-type": "application/json"}
    )
    assert r.status_code in (200, 422)


def test_health_is_degraded_unless_all_models_loaded(client, monkeypatch):
    monkeypatch.setattr(model_manager, "models_loaded", {"logistic_regression": True, "lstm": False, "bert": True})
    assert client.get("/api/v1/health").json()["status"] == "degraded"


def test_malformed_results_file_is_503(client, monkeypatch, tmp_path):
    path = tmp_path / "r.json"
    path.write_text(json.dumps({"models": {"lr": {"accuracy": 0.9}}}), encoding="utf-8")
    monkeypatch.setattr(settings, "RESULTS_PATH", str(path))
    assert client.get("/api/v1/metrics").status_code == 503
