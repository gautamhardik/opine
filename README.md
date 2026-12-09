<div align="center">

# The Screening Room

**Three sentiment models read the same movie review side by side: TF-IDF + logistic regression, a Bi-LSTM and a fine-tuned BERT.**

[![CI](https://github.com/gautamhardik/Sentiment-Analysis/actions/workflows/ci.yml/badge.svg)](https://github.com/gautamhardik/Sentiment-Analysis/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/demo-Hugging%20Face%20Space-ff9d00)](https://hardik-25-sentiment-analysis.hf.space/)
![Python 3.13](https://img.shields.io/badge/python-3.13-3776ab)
![Node 24](https://img.shields.io/badge/node-24-5fa04e)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

[Live demo](https://hardik-25-sentiment-analysis.hf.space/) · [Results](#results) · [Run it](#run-it-locally) · [API](#api)

https://github.com/user-attachments/assets/5c47cc05-40f5-4e9a-ad10-e32d959c6cc8

</div>

## What it does

Paste a movie review and the app runs it through three models that work in very different ways:

| Model | How it reads the review |
|---|---|
| **Logistic regression** ("The Statistician") | Counts weighted words and two-word phrases (TF-IDF) and shows which ones pushed the verdict each way |
| **Bi-LSTM** ("The Sequentialist") | Reads the words in order, forwards and backwards |
| **BERT** ("The Contextualist") | Reads every word in the context of every other word (first 128 word pieces) |

You get each model's verdict, its confidence and its response time, plus a majority verdict. When the models disagree, or the verdict is negative, the review is flagged for a human look. Disagreements are the interesting part: sarcasm, mixed reviews and negation trip up the simpler models first.

## Results

All three models were evaluated on the full **IMDb test split (25,000 reviews, half positive)** with the same preprocessing and decision thresholds the app uses. The numbers come from [`results/imdb_test.json`](results/imdb_test.json), produced by [`scripts/evaluate_imdb.py`](scripts/evaluate_imdb.py).

| Model | Accuracy | Precision | Recall | F1 | Threshold |
|---|---:|---:|---:|---:|---:|
| Logistic regression (TF-IDF) | 89.20% | 88.93% | 89.55% | 89.24% | 0.50 |
| Bi-LSTM | 82.78% | 81.63% | 84.61% | 83.09% | 0.40 |
| BERT (fine-tuned) | 87.18% | 86.08% | 88.69% | 87.37% | 0.49 |
| Majority vote of the three | 89.23% | 88.40% | 90.31% | 89.34% | – |

All three models agree on 77.2% of the test reviews.

Notes:

- BERT reads only the first 128 word pieces; IMDb test reviews average about 230 words, so long reviews are cut. This is a likely reason it scores below the simpler TF-IDF model here; it has not been tested with longer inputs.
- The decision thresholds (0.40 for the Bi-LSTM, 0.49 for BERT) were chosen during training on validation data. The training code and data splits are not in this repository, so it cannot be shown that the test split was never used in training. BERT's saved training config reports 87.45% on its validation data, close to the 87.18% measured here.
- The majority vote is 0.03 points above logistic regression alone, which is within noise for 25,000 reviews.
- Earlier versions of this README quoted higher figures (90.15%, 84.67% and 91.68%) that no result file supported. The table above replaces them.

Reproduce:

```bash
pip install -r requirements-dev.txt torch --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
python scripts/evaluate_imdb.py --split test --out results/imdb_test.json
```

## Models

What can be read from the saved model files in this repository:

| | Logistic regression | Bi-LSTM | BERT |
|---|---|---|---|
| Files | `models_ml/` (12.4 MB) | `models_lstm/` (78 MB) + `data/tokenizer.pkl`, `data/config.pkl` | `models_bert/tuned/` (438 MB) |
| Input | Lower-cased, lemmatised words, stop words removed (negations kept) | Lower-cased words, first 300 tokens, 50,000-word vocabulary | WordPiece tokens, first 128 |
| Architecture | TF-IDF on words and bigrams (349,458 features, `min_df=2`, `max_df=0.9`, sublinear TF) + L2 logistic regression (`C=1`, lbfgs) | Embedding (128-d) → spatial dropout 0.2 → bidirectional LSTM (64 units each way) → dropout 0.5 → sigmoid | `bert-base-uncased` fine-tuned for two classes (2 epochs, learning rate 5e-5, batch 16) |
| Parameters | 349,459 | 6,498,945 | 109.5 M |
| Framework | scikit-learn 1.8 | Trained in Keras; served by PyTorch `nn.LSTM` with the same weights | Hugging Face Transformers on PyTorch |

## Architecture

```mermaid
flowchart LR
    B[Browser] -->|static files| N[nginx :7860]
    B -->|/api/*| N
    N --> G[Express gateway :4000<br/>validation · rate limit · error mapping]
    G --> M[FastAPI model service :8000]
    M --> LR[TF-IDF + LR]
    M --> L[Bi-LSTM]
    M --> T[BERT]
```

- **nginx** serves the static frontend and adds security headers. It is the only port exposed.
- **Express gateway** (`backend/`) is the public API: it validates input (10–5,000 characters), rate-limits each visitor (60 analyses per 15 minutes), and turns internal failures into plain messages.
- **Model service** (`ml_service/`) loads the three models once at startup and runs them. It is reachable only from inside the container.
- **supervisord** runs all three processes in one container, as a non-root user, so the same image runs locally and on Hugging Face Spaces.

## Run it locally

The model files are stored with Git LFS, so install [Git LFS](https://git-lfs.com/) before cloning.

```bash
git clone https://github.com/gautamhardik/Sentiment-Analysis.git
cd Sentiment-Analysis
git lfs pull
```

**With Docker** (recommended):

```bash
docker compose up --build
```

Open <http://localhost:7860>. The models take about a minute to load; `/api/v1/health` returns 200 once they are ready.

**Without Docker** (Python 3.13 and Node 20+):

```bash
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-dev.txt
cd ml_service && uvicorn main:app --port 8000          # terminal 1

cd backend && npm ci && npm start                      # terminal 2, serves the site on :4000
```

Open <http://localhost:4000>.

## Tests

```bash
pytest                      # model service: API contract, preprocessing, and real-model checks
cd backend && npm test      # gateway: validation, rate limiting, error mapping
ruff check .
```

The real-model tests are skipped automatically when the LFS files are not pulled, which is how they run in CI.

## API

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/predict` | `{"text": "..."}` → each model's label, confidence, latency and reasoning, plus the majority verdict |
| `GET` | `/api/v1/metrics` | Test-set metrics from `results/imdb_test.json`, parameter counts, file sizes and live median latency |
| `GET` | `/api/v1/models` | Short description of each model |
| `GET` | `/api/v1/health` | 200 when the models are loaded, 503 otherwise |

```bash
curl -s http://localhost:7860/api/v1/predict \
  -H 'content-type: application/json' \
  -d '{"text": "The acting was wonderful but the plot made no sense at all."}'
```

## Project structure

```
backend/            Express gateway (src/) and its tests (test/)
ml_service/         FastAPI model service: app/api, app/services, app/utils
frontend/           Static site: index.html (analyser), inside.html (how it works)
models_ml/          TF-IDF vectoriser and logistic regression (Git LFS)
models_lstm/        Bi-LSTM Keras model (Git LFS)
models_bert/tuned/  Fine-tuned BERT weights, tokenizer and threshold (Git LFS)
data/               Bi-LSTM tokenizer and config
results/            Evaluation output (imdb_test.json)
scripts/            evaluate_imdb.py
tests/              Model service tests
Dockerfile          One image: nginx + gateway + model service under supervisord
```

## Limitations

- Trained on English movie reviews only. Product, restaurant or social-media text is outside what these models have seen.
- Binary output: there is no neutral class. A "Mixed / No Consensus" verdict only means the models disagreed.
- BERT reads the first 128 word pieces of a review.
- The training notebooks are not included, so training cannot be re-run from this repository; evaluation can.

## Data and credits

- **IMDb Large Movie Review Dataset**: Andrew L. Maas, Raymond E. Daly, Peter T. Pham, Dan Huang, Andrew Y. Ng and Christopher Potts. *Learning Word Vectors for Sentiment Analysis.* ACL 2011. [Dataset page](https://ai.stanford.edu/~amaas/data/sentiment/); test split loaded from [`stanfordnlp/imdb`](https://huggingface.co/datasets/stanfordnlp/imdb).
- **BERT**: `bert-base-uncased` by Google (Apache 2.0), via Hugging Face Transformers.
- Libraries: scikit-learn, Keras, PyTorch, FastAPI, Express, nginx.

The application, the three trained models, the evaluation script and the deployment are my own work.

## Author

**Hardik Gautam**

- GitHub: [@gautamhardik](https://github.com/gautamhardik)
- Hugging Face: [Hardik-25](https://huggingface.co/Hardik-25)

## License

MIT. See [LICENSE](LICENSE).
