# The Screening Room: one container with nginx (static site + reverse proxy),
# the Express gateway and the Python model service, run by supervisord.
# Port 7860 (the Hugging Face Spaces default). Runs as an unprivileged user.

FROM node:24-bookworm-slim AS gateway-deps
WORKDIR /gateway
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM python:3.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    KERAS_BACKEND=torch \
    HF_HUB_OFFLINE=1 \
    NLTK_DATA=/usr/share/nltk_data

RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx supervisor libstdc++6 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=gateway-deps /usr/local/bin/node /usr/local/bin/node

RUN pip install torch==2.14.1 --index-url https://download.pytorch.org/whl/cpu
COPY ml_service/requirements.txt /tmp/requirements.txt
RUN pip install -r /tmp/requirements.txt \
    && python -m nltk.downloader -d "$NLTK_DATA" -q stopwords wordnet

RUN useradd --create-home --uid 1000 user
WORKDIR /app

COPY --chown=user:user nginx.conf supervisord.conf ./
COPY --chown=user:user --from=gateway-deps /gateway/node_modules ./backend/node_modules
COPY --chown=user:user backend/package.json ./backend/
COPY --chown=user:user backend/src ./backend/src
COPY --chown=user:user ml_service ./ml_service
COPY --chown=user:user frontend ./frontend
COPY --chown=user:user models_ml ./models_ml
COPY --chown=user:user models_lstm ./models_lstm
COPY --chown=user:user models_bert/tuned ./models_bert/tuned
COPY --chown=user:user data ./data
COPY --chown=user:user results ./results

USER user

ENV NODE_ENV=production \
    PORT=4000 \
    ML_SERVICE_URL=http://127.0.0.1:8000 \
    TRUST_PROXY=2

EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:7860/api/v1/health', timeout=4)"

CMD ["supervisord", "-c", "/app/supervisord.conf"]
