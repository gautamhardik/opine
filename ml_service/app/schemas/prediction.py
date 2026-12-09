from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.config import settings

ModelKey = Literal["lr", "lstm", "bert"]


class PredictRequest(BaseModel):
    text: str = Field(
        ..., min_length=1, max_length=settings.MAX_TEXT_CHARS, description="The movie review text to analyse"
    )
    models: List[ModelKey] = Field(
        default=["lr", "lstm", "bert"], min_length=1, max_length=3, description="Models to run"
    )

    @field_validator("text")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("text must not be blank")
        return v

    @field_validator("models")
    @classmethod
    def unique_models(cls, v: List[str]) -> List[str]:
        return list(dict.fromkeys(v))


class ModelPrediction(BaseModel):
    name: str
    label: str
    confidence: float
    latency_ms: float
    top_positive_words: Optional[List[str]] = None
    top_negative_words: Optional[List[str]] = None
    reasoning: str


class ModelVersions(BaseModel):
    lr: str
    lstm: str
    bert: str


class PredictMetadata(BaseModel):
    model_versions: ModelVersions


class OverallPrediction(BaseModel):
    label: str
    agreement: str
    needs_human_review: Optional[bool] = False


class TimingInfo(BaseModel):
    total_ms: float


class PredictResponse(BaseModel):
    overall: OverallPrediction
    models: Dict[str, Any]
    timing: TimingInfo
    metadata: PredictMetadata
    errors: Optional[List[Dict[str, str]]] = None
