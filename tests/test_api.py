"""API contract tests. The models are replaced by stubs, so these run without the model files."""

import json

import pytest
from fastapi.testclient import TestClient

from app.api import routes
from app.config import settings
from app.schemas.prediction import ModelPrediction
from main import app


def _stub(label: str):
    def fn(text: str, record: bool = True):
        return ModelPrediction(name="stub", label=label, confidence=0.9, latency_ms=1.0, reasoning="stub")

    return fn


def _broken(text: str, record: bool = True):
    raise RuntimeError("boom")


@pytest.fixture
def client(monkeypatch):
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
        }
    ]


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
