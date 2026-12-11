"""Text cleaning shared by the model service and scripts/evaluate_imdb.py.

Serving and evaluation call the same functions, so the published results
describe what the app does.
"""

import re

import nltk
import numpy as np
from nltk.corpus import stopwords
from nltk.stem import WordNetLemmatizer

# ─── NLTK Setup ──────────────────────────────────────────────────────────────


def ensure_nltk_resources():
    """Download required NLTK data if not already present."""
    resources = [
        ("corpora/stopwords", "stopwords"),
        ("corpora/wordnet", "wordnet"),
    ]
    for path, name in resources:
        try:
            nltk.data.find(path)
        except LookupError:
            nltk.download(name, quiet=True)


ensure_nltk_resources()

STOP_WORDS = set(stopwords.words("english"))
# Preserve negation words — removing them destroys semantic inversion signals
_NEGATION_WORDS = {
    "no",
    "nor",
    "not",
    "never",
    "don't",
    "didn't",
    "isn't",
    "wasn't",
    "aren't",
    "won't",
    "can't",
    "couldn't",
    "shouldn't",
    "wouldn't",
    "hasn't",
    "haven't",
    "hadn't",
    "doesn't",
    "n't",
}
STOP_WORDS = STOP_WORDS - _NEGATION_WORDS
LEMMATIZER = WordNetLemmatizer()


# ─── Contraction Expansion ────────────────────────────────────────────────────

CONTRACTION_MAP = {
    "don't": "do not",
    "didn't": "did not",
    "doesn't": "does not",
    "won't": "will not",
    "wouldn't": "would not",
    "couldn't": "could not",
    "shouldn't": "should not",
    "can't": "cannot",
    "isn't": "is not",
    "aren't": "are not",
    "wasn't": "was not",
    "weren't": "were not",
    "hasn't": "has not",
    "haven't": "have not",
    "hadn't": "had not",
    "ain't": "is not",
    "i'm": "i am",
    "you're": "you are",
    "he's": "he is",
    "she's": "she is",
    "it's": "it is",
    "we're": "we are",
    "they're": "they are",
    "i've": "i have",
    "you've": "you have",
    "we've": "we have",
    "they've": "they have",
    "i'll": "i will",
    "you'll": "you will",
    "he'll": "he will",
    "she'll": "she will",
    "we'll": "we will",
    "they'll": "they will",
    "i'd": "i would",
    "you'd": "you would",
    "he'd": "he would",
    "she'd": "she would",
    "we'd": "we would",
    "they'd": "they would",
    "let's": "let us",
}
_CONTRACTION_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(k) for k in CONTRACTION_MAP) + r")\b",
    flags=re.IGNORECASE,
)


# Phones and web pages type curly apostrophes ("didn’t"); the contraction
# map and the training data use the straight one.
_APOSTROPHES = str.maketrans({"\u2019": "'", "\u2018": "'", "\u02bc": "'"})


def expand_contractions(text: str) -> str:
    """Expand English contractions to their full forms (curly apostrophes included)."""
    text = text.translate(_APOSTROPHES)

    def _replace(m: re.Match) -> str:
        key = m.group(1).lower()
        return CONTRACTION_MAP.get(key, m.group(1))

    return _CONTRACTION_PATTERN.sub(_replace, text)


# ─── Core Cleaning ───────────────────────────────────────────────────────────


def remove_html_tags(text: str) -> str:
    """Strip HTML tags from text."""
    return re.sub(r"<[^>]+>", " ", text)


def remove_urls(text: str) -> str:
    """Remove URLs from text."""
    return re.sub(r"http\S+|www\S+|https\S+", " ", text, flags=re.MULTILINE)


def remove_special_characters(text: str) -> str:
    """Remove non-alphabetical characters, keep spaces."""
    return re.sub(r"[^a-zA-Z\s]", " ", text)


def normalize_whitespace(text: str) -> str:
    """Collapse multiple spaces into one."""
    return re.sub(r"\s+", " ", text).strip()


# ─── Traditional ML Preprocessing (TF-IDF) ────────────────────────────────


def preprocess_for_tfidf(text: str, remove_stopwords: bool = True) -> str:
    """
    Full preprocessing pipeline for TF-IDF / Logistic Regression.

    Steps:
      1. Lowercase
      2. Expand contractions (e.g. didn't -> did not)
      3. Remove HTML
      4. Remove URLs
      5. Remove special chars
      6. Optional stopword removal
      7. Lemmatize
      8. Normalize whitespace
    """
    text = text.lower()
    text = expand_contractions(text)
    text = remove_html_tags(text)
    text = remove_urls(text)
    text = remove_special_characters(text)

    tokens = text.split()

    if remove_stopwords:
        tokens = [t for t in tokens if t not in STOP_WORDS]

    tokens = [LEMMATIZER.lemmatize(t) for t in tokens if len(t) > 1]

    return normalize_whitespace(" ".join(tokens))


# ─── Deep Learning Preprocessing (LSTM) ──────────────────────────────────


def preprocess_for_lstm(text: str) -> str:
    """
    Preprocessing pipeline for LSTM/sequence models.
    Keep in step with the cleaning used to train the Bi-LSTM.

    Steps:
      1. Lowercase
      2. Expand contractions
      3. Remove HTML
      4. Remove URLs
      5. Keep alphanumeric and basic punctuation (!?.,)
      6. Normalize whitespace
    """
    text = text.lower()
    text = expand_contractions(text)
    text = remove_html_tags(text)
    text = remove_urls(text)
    text = re.sub(r"[^a-zA-Z0-9!?., ]", "", text)
    return normalize_whitespace(text)


def text_to_sequence(text: str, tokenizer, max_len: int = 300) -> np.ndarray:
    """
    Convert text to padded integer sequence for LSTM inference.

    Args:
        text: Raw or cleaned text string.
        tokenizer: Fitted Keras Tokenizer object.
        max_len: Maximum sequence length (pad/truncate to this).

    Returns:
        Numpy array of shape (1, max_len).
    """
    cleaned = preprocess_for_lstm(text)
    seq = tokenizer.texts_to_sequences([cleaned])[0][:max_len]
    # Same as Keras pad_sequences(padding="post", truncating="post"), without importing TensorFlow.
    padded = np.zeros((1, max_len), dtype="int32")
    padded[0, : len(seq)] = seq
    return padded


# ─── Transformer Preprocessing (BERT) ────────────────────────────────────


def preprocess_for_bert(text: str) -> str:
    """
    Minimal preprocessing for BERT — the tokenizer handles most normalization.

    BERT's WordPiece tokenizer is robust; we only:
      1. Remove HTML tags
      2. Collapse excessive whitespace
    """
    text = remove_html_tags(text)
    return normalize_whitespace(text)
