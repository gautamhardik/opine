import os

# The Bi-LSTM is a Keras 3 model; run it on the PyTorch backend so the service
# needs one deep-learning framework (PyTorch, which BERT already uses).
os.environ.setdefault("KERAS_BACKEND", "torch")


def _cpu_quota() -> int | None:
    """CPUs allowed by the container's cgroup limit, or None when there is no limit."""
    for quota_file, period_file in (
        ("/sys/fs/cgroup/cpu.max", None),  # cgroup v2: "<quota> <period>" or "max <period>"
        ("/sys/fs/cgroup/cpu/cpu.cfs_quota_us", "/sys/fs/cgroup/cpu/cpu.cfs_period_us"),  # cgroup v1
    ):
        try:
            with open(quota_file) as f:
                parts = f.read().split()
            if period_file:
                with open(period_file) as f:
                    parts.append(f.read().strip())
            quota, period = parts[0], parts[1]
            if quota in ("max", "-1"):
                return None
            return max(1, int(quota) // int(period))
        except (OSError, ValueError, IndexError):
            continue
    return None


# PyTorch sizes its thread pool from the host's cores, not the container's CPU limit.
# On a 2-CPU container that meant 11 threads per request thread fighting for 2 CPUs:
# 80 s to start and a 30 s first prediction. Requests carry one review each, so a
# small pool is also faster without a limit (BERT ~60 ms at 2 threads vs 200-500 ms
# at 11 on the test machine). Set OMP_NUM_THREADS to override.
_threads = min(_cpu_quota() or os.cpu_count() or 1, 2)
for _var in ("OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_var, str(_threads))

import logging  # noqa: E402
from contextlib import asynccontextmanager  # noqa: E402

from fastapi import FastAPI, Request  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402

from app.api.routes import router  # noqa: E402
from app.config import settings  # noqa: E402
from app.services.model_loader import model_manager  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("ml_service")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.LOAD_MODELS:
        logger.info("Loading models...")
        model_manager.load_all_models()
        logger.info("Models loaded: %s", model_manager.models_loaded)
    yield


# Internal service: the browser reaches it only through the Express gateway,
# so it has no CORS middleware and no interactive docs.
app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
app.include_router(router, prefix=settings.API_V1_STR)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Say what is wrong without echoing the submitted text."""
    details = [{"loc": [str(x) for x in e.get("loc", ())], "msg": str(e.get("msg", ""))} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": details})
