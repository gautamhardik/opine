import os
from pathlib import Path

from pydantic_settings import BaseSettings

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    PROJECT_NAME: str = "The Screening Room - ML Service"
    VERSION: str = "2.0.0"
    API_V1_STR: str = "/api/v1"

    MODELS_ML_DIR: str = os.getenv("MODELS_ML_DIR", str(ROOT / "models_ml"))
    MODELS_LSTM_DIR: str = os.getenv("MODELS_LSTM_DIR", str(ROOT / "models_lstm"))
    MODELS_BERT_DIR: str = os.getenv("MODELS_BERT_DIR", str(ROOT / "models_bert" / "tuned"))
    DATA_DIR: str = os.getenv("DATA_DIR", str(ROOT / "data"))
    RESULTS_PATH: str = os.getenv("RESULTS_PATH", str(ROOT / "results" / "imdb_test.json"))

    # Set to false in tests to start the API without loading the model files.
    LOAD_MODELS: bool = True

    # Longest review accepted (characters). The gateway enforces the same limit.
    MAX_TEXT_CHARS: int = 5000

    class Config:
        case_sensitive = True


settings = Settings()
