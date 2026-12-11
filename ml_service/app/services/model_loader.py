"""Loads the three models once at startup and keeps them in memory.

The model files are part of this repository and trusted: joblib/pickle and
Keras loading can run code, so never point these paths at files you did not
produce yourself.
"""

import json
import logging
import os
import pickle
import threading

import joblib
import torch
from transformers import BertForSequenceClassification, BertTokenizerFast

from app.config import settings

logger = logging.getLogger(__name__)


class ModelManager:
    def __init__(self) -> None:
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.models_loaded = {"logistic_regression": False, "lstm": False, "bert": False}
        self.load_errors: dict = {}
        self._lock = threading.Lock()

        self.lr_model = None
        self.lr_vectorizer = None

        self.lstm_model = None  # Keras model: weights, parameter count
        self.lstm_fast = None  # PyTorch copy used for predictions (see lstm_torch.py)
        self.lstm_tokenizer = None
        self.lstm_config: dict = {}

        self.bert_model = None
        self.bert_tokenizer = None
        self.bert_threshold = 0.5
        self.lr_threshold = 0.5

    def load_all_models(self) -> None:
        with self._lock:
            self.load_lr()
            self.load_lstm()
            self.load_bert()
            self.warmup_models()

    def load_lr(self) -> None:
        try:
            self.lr_vectorizer = joblib.load(os.path.join(settings.MODELS_ML_DIR, "tfidf_vectorizer.pkl"))
            self.lr_model = joblib.load(os.path.join(settings.MODELS_ML_DIR, "sentiment_model.pkl"))
            if not hasattr(self.lr_model, "multi_class"):
                self.lr_model.multi_class = "ovr"
            info_path = os.path.join(settings.MODELS_ML_DIR, "training.json")
            if os.path.exists(info_path):
                with open(info_path, encoding="utf-8") as f:
                    self.lr_threshold = float(json.load(f).get("threshold", 0.5))
            from app.services.explainer import _feature_names

            _feature_names(self.lr_vectorizer)  # build the vocabulary lookup at startup
            self.models_loaded["logistic_regression"] = True
        except Exception as e:  # keep the service up with the other models
            self.load_errors["lr"] = str(e)
            logger.exception("Failed to load logistic regression")

    def load_lstm(self) -> None:
        try:
            import keras

            self.lstm_model = keras.saving.load_model(
                os.path.join(settings.MODELS_LSTM_DIR, "best_lstm_model.keras"), compile=False
            )
            with open(os.path.join(settings.DATA_DIR, "tokenizer.pkl"), "rb") as f:
                self.lstm_tokenizer = pickle.load(f)
            with open(os.path.join(settings.DATA_DIR, "config.pkl"), "rb") as f:
                cfg = pickle.load(f)
            self.lstm_config = {
                "max_len": int(cfg.get("max_len", 300)),
                "best_threshold": float(cfg.get("best_threshold", 0.5)),
            }
            from app.services.lstm_torch import TorchBiLSTM

            self.lstm_fast = TorchBiLSTM(self.lstm_model)
            self.models_loaded["lstm"] = True
        except Exception as e:
            self.load_errors["lstm"] = str(e)
            logger.exception("Failed to load Bi-LSTM")

    def load_bert(self) -> None:
        try:
            self.bert_tokenizer = BertTokenizerFast.from_pretrained(settings.MODELS_BERT_DIR, local_files_only=True)
            self.bert_model = BertForSequenceClassification.from_pretrained(
                settings.MODELS_BERT_DIR, local_files_only=True
            )
            self.bert_model.to(self.device).eval()
            thresh_path = os.path.join(settings.MODELS_BERT_DIR, "threshold.pkl")
            if os.path.exists(thresh_path):
                with open(thresh_path, "rb") as f:
                    self.bert_threshold = float(pickle.load(f).get("threshold", 0.5))
            self.models_loaded["bert"] = True
        except Exception as e:
            self.load_errors["bert"] = str(e)
            logger.exception("Failed to load BERT")

    def warmup_models(self) -> None:
        from app.services.predictor import predict_bert, predict_lr, predict_lstm

        for key, fn in (("logistic_regression", predict_lr), ("lstm", predict_lstm), ("bert", predict_bert)):
            if self.models_loaded[key]:
                try:
                    fn("A short warm-up review to load everything into memory.", record=False)
                except Exception:
                    logger.exception("Warm-up failed for %s", key)


model_manager = ModelManager()
