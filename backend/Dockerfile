# API IOLTY — image de production (utilisateur non privilégié, dépendances figées).
FROM python:3.12-slim AS build
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /build
COPY backend/requirements.prod.lock ./
RUN python -m venv /opt/venv && /opt/venv/bin/pip install -r requirements.prod.lock
COPY backend/pyproject.toml ./
COPY backend/app ./app
RUN /opt/venv/bin/pip install --no-deps . && /opt/venv/bin/pip check

FROM python:3.12-slim
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENVIRONMENT=production \
    UPLOAD_DIR=/data/uploads \
    ML_MODELS_DIR=/opt/models \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
RUN groupadd --system iolty && useradd --system --gid iolty --home /app iolty \
    && mkdir -p /data/uploads && chown iolty:iolty /data/uploads
WORKDIR /app
COPY --from=build /opt/venv /opt/venv
COPY backend/alembic.ini ./
COPY backend/alembic ./alembic
COPY backend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY models/ml_complet/ /opt/models/
USER iolty
RUN python -m app.ai.check_models
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
    CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health',timeout=2)"
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-proxy-headers", "--no-server-header"]
