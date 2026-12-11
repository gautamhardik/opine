import logging
from typing import List, Tuple

logger = logging.getLogger(__name__)

_FEATURE_NAMES: dict = {}


def _feature_names(vectorizer):
    """The vocabulary has ~350k entries; build the name array once per vectorizer."""
    key = id(vectorizer)
    if key not in _FEATURE_NAMES:
        _FEATURE_NAMES[key] = vectorizer.get_feature_names_out()
    return _FEATURE_NAMES[key]


def get_lr_important_words(text: str, vectorizer, model, top_n: int = 5, features=None) -> Tuple[List[str], List[str]]:
    """Top words pushing the LR verdict each way: TF-IDF value times model coefficient."""
    if not vectorizer or not model:
        return [], []

    try:
        tfidf_vec = features if features is not None else vectorizer.transform([text])
        names = _feature_names(vectorizer)
        row = tfidf_vec.tocsr()
        coef = model.coef_[0]
        importances = [(names[i], v * coef[i]) for i, v in zip(row.indices, row.data, strict=True)]

        # Sort by importance
        importances.sort(key=lambda x: x[1])

        # Skip a feature that shares a word with one already shown
        # ("movie" vs "movie ended"), but not mere substrings ("not" vs "nothing").
        def deduplicate(word_score_pairs, n, exclude_words=None):
            kept: List[str] = []
            seen = {w for phrase in (exclude_words or []) for w in phrase.split()}
            for word, _ in word_score_pairs:
                tokens = set(word.split())
                if not tokens & seen:
                    kept.append(word)
                    seen |= tokens
                if len(kept) == n:
                    break
            return kept

        # Top positive (highest positive values)
        pos_pairs = [(word, score) for word, score in reversed(importances) if score > 0]
        top_pos = deduplicate(pos_pairs, top_n)

        # Top negative (lowest negative values), excluding any already in positive
        neg_pairs = [(word, score) for word, score in importances if score < 0]
        top_neg = deduplicate(neg_pairs, top_n, exclude_words=top_pos)

        return top_pos, top_neg
    except Exception:
        logger.exception("Could not compute LR explanation words")
        return [], []


def generate_reasoning(model_name: str, confidence: float, latency: float) -> str:
    """Short plain-language note on how the model reached its verdict."""
    level = "high" if confidence >= 0.80 else "moderate" if confidence >= 0.60 else "low"
    notes = {
        "lr": f"Weighted word and two-word phrase counts (TF-IDF) gave {level} confidence.",
        "lstm": f"Read the review word by word in both directions; {level} confidence.",
        "bert": f"Read the first 128 word pieces in full context with 12 attention layers; {level} confidence.",
    }
    return notes.get(model_name, "")
