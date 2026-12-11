<div align="center">

<img src="assets/banner.jpg" width="100%" alt="opine: three critics, one review. Sentiment analysis, read three ways.">

<br>

[![Live demo](https://img.shields.io/badge/Live_demo-Hugging_Face_Space-ff5a36?style=for-the-badge&logo=huggingface&logoColor=white)](https://hardik-25-opine.hf.space/)
[![CI](https://img.shields.io/github/actions/workflow/status/gautamhardik/opine/ci.yml?branch=main&style=for-the-badge&label=CI&logo=githubactions&logoColor=white)](https://github.com/gautamhardik/opine/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2bd4a4?style=for-the-badge)](LICENSE)

![Python 3.13](https://img.shields.io/badge/Python-3.13-3776ab?style=flat-square&logo=python&logoColor=white)
![Node 24](https://img.shields.io/badge/Node-24-5fa04e?style=flat-square&logo=nodedotjs&logoColor=white)
![PyTorch](https://img.shields.io/badge/PyTorch-ee4c2c?style=flat-square&logo=pytorch&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-f7931e?style=flat-square&logo=scikitlearn&logoColor=white)
![Transformers](https://img.shields.io/badge/Transformers-ffd21e?style=flat-square&logo=huggingface&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ed?style=flat-square&logo=docker&logoColor=white)

### Paste a review of anything (a film, a restaurant, a product, even a tweet) and watch three very different sentiment models decide what it means.

**[Try it live](https://hardik-25-opine.hf.space/)** · [Meet the critics](#-meet-the-critics) · [Results](#-results) · [Run it](#-run-it-locally) · [API](#-api)

https://github.com/user-attachments/assets/4bc9012f-c8a9-4175-9311-0b382101b039

</div>

<br>

<div align="center">

| 🎭 **3** critics | 🌍 **4** kinds of text | 🏆 **92.6%** BERT, mean accuracy | 🗳️ **90.5%** majority vote | ⚡ **~1 ms** fastest verdict |
|:---:|:---:|:---:|:---:|:---:|
| TF-IDF + LR · Bi-LSTM · BERT | films · businesses · products · tweets | over four held-out test sets | of all three critics | logistic regression on CPU |

</div>

## 🎭 Meet the critics

The same review goes to three models that read in very different ways. Where they agree, you can trust the verdict more; where they split, the review is flagged for a human read.

| | 🧮 **The Statistician** | 🔁 **The Sequentialist** | 🌐 **The Contextualist** |
|---|---|---|---|
| **Model** | TF-IDF + logistic regression | Bidirectional LSTM | Fine-tuned BERT |
| **How it reads** | Counts weighted words and two-word phrases, and shows which ones pushed the verdict each way | Reads the words in order, forwards and backwards | Reads every word in the context of every other word (first 128 word pieces) |
| **Parameters** | 400,001 | 6.5 M | 109.5 M |
| **Mean accuracy** | 88.0% | 86.0% | **92.6%** |
| **Typical time** | ~1 ms | ~1–2 ms | ~60–70 ms |

Mean accuracy is over the four test sets in [Results](#-results); times are single reviews on CPU, measured on the live Space and locally.

<table>
  <tr>
    <td width="50%"><img src="assets/verdict.jpg" alt="A sarcastic review: two critics say positive, the Contextualist disagrees, flagged as a split decision"></td>
    <td width="50%"><img src="assets/critics.jpg" alt="The How it works page: the three critics as 3D shapes under a spotlight, with a live sample"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>A split verdict.</b> Sarcasm fools the two simpler critics; the Contextualist dissents.</sub></td>
    <td align="center"><sub><b>How it works.</b> The three critics, a live sample, and the scorecard below.</sub></td>
  </tr>
</table>

## ✨ What you get

- **A verdict from each critic**: its label, confidence and response time, plus a small picture of how it read the review (weighted words and phrases, word by word in both directions, every word against every other).
- **A majority verdict**, flagged for a human read when the critics disagree, one of them is unsure (confidence below 0.6) or one fails.
- **The words that swayed the Statistician**, highlighted in your review.
- **Samples and a dice** that deals a random review from a bank of thirty, written to include easy, mixed and tricky cases.
- **Recent takes**, kept only in your browser (local storage) and cleared with one click. Nothing is stored on the server.
- **How it works**: the three critics, how a verdict happens, and a scorecard you can switch by dataset (films, businesses, products, tweets) and metric (accuracy, precision, recall, F1).

Confidence runs from 0.5 (right at a model's decision threshold) to 1.0 (as far from it as possible), on the same scale for all three models. Text with no words the models know (emoji, numbers, Chinese or Japanese script) is rejected instead of guessed at. Other languages written in the Latin alphabet are not detected: they get an English-trained guess, which is unreliable. Disagreements are the interesting part: sarcasm, mixed reviews and negation trip up the simpler models first.

## 📊 Results

Accuracy on held-out test sets, with the same preprocessing and decision thresholds the app uses. IMDb is its full test split; the other three are 2,000 texts sampled (seeded) from each test split. None of these texts were used in this round of training or for choosing settings (two caveats under [Training](#-training)). The numbers come from [`results/`](results/), produced by [`scripts/evaluate_imdb.py`](scripts/evaluate_imdb.py). Best in each column in bold.

| Model | 🎬 Films (IMDb)<br><sub>n=25,000</sub> | 🍽️ Businesses (Yelp)<br><sub>n=2,000</sub> | 📦 Products (Amazon)<br><sub>n=2,000</sub> | 🐦 Tweets<br><sub>n=2,000</sub> | Mean |
|---|---:|---:|---:|---:|---:|
| Logistic regression (TF-IDF) | 88.8% | 93.8% | 88.6% | 80.8% | 88.0% |
| Bi-LSTM | 86.2% | 92.0% | 88.2% | 77.7% | 86.0% |
| BERT (fine-tuned) | 89.5% | 94.2% | **94.7%** | **92.1%** | **92.6%** |
| Majority vote of the three | **90.4%** | **95.0%** | 91.5% | 85.2% | 90.5% |
| Always guessing the more common answer | 50.0% | 53.3% | 50.0% | 64.2% | |
| All three agree | 80.1% | 87.9% | 85.6% | 72.5% | |

<details>
<summary><b>Before and after multi-domain training</b></summary>

<br>

The first versions of the models were trained on film reviews only (their results are kept in [`results/imdb_only_models/`](results/imdb_only_models/)). Same test sets, old → new:

| Model | Films (IMDb) | Businesses (Yelp) | Products (Amazon) | Tweets | Mean |
|---|---:|---:|---:|---:|---:|
| Logistic regression (TF-IDF) | 89.2% → 88.8% | 86.0% → 93.8% | 82.7% → 88.6% | 63.9% → 80.8% | 80.4% → 88.0% |
| Bi-LSTM | 82.8% → 86.2% | 77.2% → 92.0% | 76.5% → 88.2% | 49.7% → 77.7% | 71.6% → 86.0% |
| BERT (fine-tuned) | 87.2% → 89.5% | 87.4% → 94.2% | 90.3% → 94.7% | 78.2% → 92.1% | 85.8% → 92.6% |
| Majority vote | 89.2% → 90.4% | 86.9% → 95.0% | 85.6% → 91.5% | 65.5% → 85.2% | 81.8% → 90.5% |

</details>

<details>
<summary><b>Film reviews in detail</b> (IMDb test split, 25,000 reviews, half positive)</summary>

<br>

| Model | Accuracy | Precision | Recall | F1 | Threshold |
|---|---:|---:|---:|---:|---:|
| Logistic regression (TF-IDF) | 88.82% | 89.15% | 88.39% | 88.77% | 0.49 |
| Bi-LSTM | 86.20% | 88.39% | 83.34% | 85.79% | 0.36 |
| BERT (fine-tuned) | 89.54% | 87.91% | 91.70% | 89.77% | 0.46 |
| Majority vote of the three | 90.44% | 90.90% | 89.89% | 90.39% | – |

</details>

<details>
<summary><b>Notes on the numbers, and how to reproduce them</b></summary>

<br>

- With 2,000 texts per set, differences of 1–2 points are within noise. The IMDb figures (25,000 reviews) are tighter.
- The tweet test set is unbalanced (64% negative after removing neutral tweets), so compare against the 64.2% you would get by always answering "negative". Tweets are still the hardest case for the two simpler models: they call too many negative tweets positive. Thresholds are chosen by balanced accuracy (see Training), so the validation split's own mix (72% positive, against 63% negative in the test split) does not pull them; switching to that rule moved the Bi-LSTM from 75.7% to 77.7% on tweets and changed the other two models by less than half a point.
- BERT reads only the first 128 word pieces. IMDb test reviews average about 230 words, so long reviews are cut short.
- 295 of the 25,000 IMDb test reviews (1.2%) are longer than the app's 5,000-character limit. They are included above; the app would ask for a shorter text.
- Earlier versions of this README quoted higher figures that no result file supported. The tables above replace them.

Reproduce (BERT is much faster on a GPU):

```bash
pip install -r requirements-dev.txt torch --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
python scripts/evaluate_imdb.py --split test --out results/imdb_test.json
python scripts/evaluate_imdb.py --dataset tweets --limit 2000 --out results/tweets_test_2000.json   # also yelp, amazon
```

</details>

## 🧠 Training

All three models were retrained on four kinds of text, using only each dataset's **train** split, half positive and half negative per domain.

| Domain | Source | Training texts | Validation texts |
|---|---|---:|---:|
| 🎬 Film reviews | IMDb train split | 23,000 | 2,000 |
| 🍽️ Business reviews | Yelp polarity, train split | 25,000 | 2,000 |
| 📦 Product reviews | Amazon polarity, first train shard (title + text) | 25,000 | 2,000 |
| 🐦 Tweets | TweetEval sentiment, neutral removed | 14,186 | 1,131 (its validation split) |

Validation texts are used only to pick settings: `C` for logistic regression and the epoch for the Bi-LSTM and BERT by mean accuracy over the four domains, and each model's decision threshold by mean *balanced* accuracy (the average of the recall on positive and on negative texts) over the four domains. Balanced accuracy keeps the threshold from following how unbalanced a validation split happens to be. [`scripts/tune_thresholds.py`](scripts/tune_thresholds.py) applies that rule to saved validation probabilities.

The test sets were not used for training or for choosing settings, with two caveats: BERT started from an earlier IMDb fine-tune whose training data was not recorded (it may have included the IMDb validation slice used here to pick BERT's threshold), and 123 of the 25,000 IMDb test reviews also appear word for word in the IMDb training sample (Yelp: 1 of 38,000 test texts; Amazon and tweets: none). They were not removed; at 0.5% of IMDb they move its figures by at most about half a point.

<details>
<summary><b>Training commands and details</b></summary>

<br>

```bash
python scripts/build_training_data.py --out build/training
python scripts/train_lr.py   --data build/training --out build/candidate
python scripts/train_lstm.py --data build/training --out build/candidate
python scripts/train_bert.py --data build/training --out build/candidate --per-domain 25000 --batch-size 32 --epochs 2   # GPU recommended
python scripts/evaluate_imdb.py --models-root build/candidate --dataset tweets --limit 2000
# Re-tune thresholds without retraining: save validation probabilities, then pick and install
python scripts/evaluate_imdb.py --parquet build/training/val.parquet --save-probs build/probs
python scripts/tune_thresholds.py --data build/training --probs build/probs --install
```

- The Bi-LSTM trains in PyTorch on packed sequences and is then copied into the same Keras architecture the app loads; the script checks that the app's serving path gives the same output.
- BERT continues from the earlier IMDb fine-tune (`bert-base-uncased`, 2 epochs, learning rate 5e-5) on all the training texts (up to 2 more epochs, learning rate 2e-5, batch 32, 128 word pieces, keeping the epoch with the best validation score). The data used for that first fine-tune is not recorded.
- Logistic regression and the Bi-LSTM were trained on a CPU; BERT on a Kaggle GPU.

**What the saved model files contain:**

| | Logistic regression | Bi-LSTM | BERT |
|---|---|---|---|
| Files | `models_ml/` (20 MB) | `models_lstm/` (26 MB) + `data/tokenizer.pkl`, `data/config.pkl` | `models_bert/tuned/` (438 MB) |
| Input | Lower-cased, lemmatised words, stop words removed (negations kept) | Lower-cased words, first 300 tokens, 50,000-word vocabulary | WordPiece tokens, first 128 |
| Architecture | TF-IDF on words and bigrams (400,000 features, `min_df=2`, `max_df=0.9`, sublinear TF) + L2 logistic regression (`C=4`, lbfgs) | Embedding (128-d) → spatial dropout 0.2 → bidirectional LSTM (64 units each way) → dropout 0.5 → sigmoid | `bert-base-uncased` fine-tuned for two classes on IMDb, then on all four domains |
| Parameters | 400,001 | 6,498,945 | 109.5 M |
| Framework | scikit-learn 1.8 | Trained in PyTorch, saved as a Keras model; served by PyTorch `nn.LSTM` with the same weights | Hugging Face Transformers on PyTorch |

</details>

## 🏗️ Architecture

```mermaid
flowchart LR
    B([Browser]) -->|static files| N[nginx :7860]
    B -->|/api/*| N
    N --> G[Express gateway :4000<br/>validation · rate limit · error mapping]
    G --> M[FastAPI model service :8000]
    M --> LR[🧮 TF-IDF + LR]
    M --> L[🔁 Bi-LSTM]
    M --> T[🌐 BERT]
```

- **nginx** serves the static frontend and adds security headers. It is the only port exposed.
- **Express gateway** (`backend/`) is the public API: it validates input (10–5,000 characters), rate-limits each visitor (60 analyses and 300 status or metrics requests per 15 minutes), and turns internal failures into plain messages.
- **Model service** (`ml_service/`) loads the three models once at startup and runs them. It is reachable only from inside the container.
- **supervisord** runs all three processes in one container, as a non-root user, so the same image runs locally and on Hugging Face Spaces.

## 🚀 Run it locally

The model files are stored with Git LFS, so install [Git LFS](https://git-lfs.com/) before cloning.

```bash
git clone https://github.com/gautamhardik/opine.git
cd opine
git lfs pull
```

**With Docker** (recommended):

```bash
docker compose up --build
```

Open <http://localhost:7860>. The models take about 15 seconds to load (measured on a 2-CPU container); `/api/v1/health` returns 200 once they are ready.

<details>
<summary><b>Without Docker</b> (Python 3.13 and Node 20+)</summary>

<br>

```bash
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-dev.txt
cd ml_service && uvicorn main:app --port 8000          # terminal 1

cd backend && npm ci && npm start                      # terminal 2, serves the site on :4000
```

Open <http://localhost:4000>.

</details>

## 🧪 Tests

```bash
pytest                      # model service: API contract, preprocessing, and real-model checks
cd backend && npm test      # gateway: validation, rate limiting, error mapping
ruff check .
```

The real-model tests are skipped automatically when the LFS files are not pulled, which is how they run in CI.

## 🔌 API

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/predict` | `{"text": "..."}` → each model's label, confidence, latency and reasoning, plus the majority verdict |
| `GET` | `/api/v1/metrics` | Test-set metrics from `results/` (films, restaurants, products, tweets), parameter counts, file sizes and live median latency |
| `GET` | `/api/v1/models` | Short description of each model |
| `GET` | `/api/v1/health` | 200 when the models are loaded, 503 otherwise |

```bash
curl -s https://hardik-25-opine.hf.space/api/v1/predict \
  -H 'content-type: application/json' \
  -d '{"text": "The acting was wonderful but the plot made no sense at all."}'
```

The public API always runs all three models. Errors come back as JSON with an `error` message: 400 for invalid input (with `details`) or text with no words the models know, 413 for a body over 32 KB, 429 when the rate limit is hit, and 502/503/504 when the model service fails, is not ready or times out.

<details>
<summary><b>Project structure</b></summary>

<br>

```
backend/            Express gateway (src/) and its tests (test/)
ml_service/         FastAPI model service: app/api, app/services, app/utils
frontend/           Static site: index.html (analyser), inside.html (how it works), self-hosted fonts and three.js
models_ml/          TF-IDF vectoriser and logistic regression (Git LFS)
models_lstm/        Bi-LSTM Keras model (Git LFS)
models_bert/tuned/  Fine-tuned BERT weights, tokenizer and threshold (Git LFS)
data/               Bi-LSTM tokenizer and config
results/            Evaluation output: one file per test set; imdb_only_models/ holds the earlier film-only models' results
scripts/            Training (build_training_data, train_lr, train_lstm, train_bert) and evaluation (evaluate_imdb)
tests/              Model service tests
assets/             Banner and screenshots for this README
Dockerfile          One image: nginx + gateway + model service under supervisord
```

</details>

## ⚠️ Limitations

- English only. Trained on reviews of films, businesses and products plus tweets; other kinds of text (news, emails, long essays) have not been measured.
- Binary output: there is no neutral class. A "Split decision" only means the models disagreed, not that the review is neutral.
- BERT reads the first 128 word pieces of a review.
- The first BERT fine-tune (IMDb) predates the training scripts in this repository, so what it was trained on is not recorded.

## 🙏 Data and credits

- **IMDb Large Movie Review Dataset**: Andrew L. Maas, Raymond E. Daly, Peter T. Pham, Dan Huang, Andrew Y. Ng and Christopher Potts. *Learning Word Vectors for Sentiment Analysis.* ACL 2011. [Dataset page](https://ai.stanford.edu/~amaas/data/sentiment/); test split loaded from [`stanfordnlp/imdb`](https://huggingface.co/datasets/stanfordnlp/imdb).
- **Yelp and Amazon polarity**: Xiang Zhang, Junbo Zhao and Yann LeCun. *Character-level Convolutional Networks for Text Classification.* NeurIPS 2015. Loaded from [`fancyzhx/yelp_polarity`](https://huggingface.co/datasets/fancyzhx/yelp_polarity) and [`fancyzhx/amazon_polarity`](https://huggingface.co/datasets/fancyzhx/amazon_polarity).
- **TweetEval sentiment**: Francesco Barbieri, Jose Camacho-Collados, Leonardo Neves and Luis Espinosa-Anke. *TweetEval: Unified Benchmark and Comparative Evaluation for Tweet Classification.* Findings of EMNLP 2020 (data from SemEval-2017 Task 4). Loaded from [`cardiffnlp/tweet_eval`](https://huggingface.co/datasets/cardiffnlp/tweet_eval).
- **BERT**: `bert-base-uncased` by Google (Apache 2.0), via Hugging Face Transformers.
- Libraries: scikit-learn, NLTK (stopwords, WordNet), Keras, PyTorch, Hugging Face Transformers and Datasets, FastAPI, Express, nginx, three.js (MIT, for the 3D critics).
- Fonts (SIL Open Font Licence, self-hosted): Instrument Serif, Inter Tight, Manrope (logo) and JetBrains Mono.
- None of these datasets is redistributed here; see each dataset page for its terms of use.

My own work: the application, the training and fine-tuning of the three models, the training and evaluation scripts and the deployment. BERT's base weights and the libraries above are not.

## 👤 Author

<div align="center">

**Hardik Gautam**

[![GitHub](https://img.shields.io/badge/GitHub-gautamhardik-181717?style=for-the-badge&logo=github)](https://github.com/gautamhardik)
[![Hugging Face](https://img.shields.io/badge/Hugging_Face-Hardik--25-ffd21e?style=for-the-badge&logo=huggingface&logoColor=black)](https://huggingface.co/Hardik-25)

<sub>MIT licence. See <a href="LICENSE">LICENSE</a>.</sub>

</div>
