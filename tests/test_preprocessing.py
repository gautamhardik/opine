import numpy as np

from app.utils.preprocessing import (
    expand_contractions,
    preprocess_for_bert,
    preprocess_for_lstm,
    preprocess_for_tfidf,
    text_to_sequence,
)


class _Tokenizer:
    """Minimal stand-in for the Keras Tokenizer: one id per known word."""

    vocab = {"good": 1, "movie": 2, "not": 3}

    def texts_to_sequences(self, texts):
        return [[self.vocab[w] for w in t.split() if w in self.vocab] for t in texts]


def test_contractions_expand_and_keep_negation():
    assert expand_contractions("I didn't like it") == "I did not like it"
    assert "not" in preprocess_for_tfidf("It wasn't good").split()


def test_tfidf_cleaning_removes_html_urls_and_stopwords():
    out = preprocess_for_tfidf("<br />The movies were GREAT! See https://www.imdb.com/title/tt0111161/")
    assert "<br" not in out and "http" not in out
    assert "the" not in out.split()
    assert "movie" in out.split()  # lemmatised
    assert "great" in out.split()


def test_lstm_cleaning_keeps_basic_punctuation():
    # HTML tags become spaces, as in training.
    assert preprocess_for_lstm("Great!!  <b>Fun</b>, really?") == "great!! fun , really?"


def test_bert_cleaning_is_minimal():
    assert preprocess_for_bert("A <i>Fine</i>   Film") == "A Fine Film"


def test_sequence_is_post_padded_and_truncated():
    seq = text_to_sequence("good movie not good", _Tokenizer(), max_len=3)
    assert seq.shape == (1, 3) and seq.dtype == np.int32
    assert seq.tolist() == [[1, 2, 3]]
    padded = text_to_sequence("good", _Tokenizer(), max_len=4)
    assert padded.tolist() == [[1, 0, 0, 0]]
