# Stage 1: build React frontend (Safari 15 target)
FROM node:20-alpine AS frontend-build
WORKDIR /build/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# Stage 2: FastAPI backend + static frontend bundle
FROM python:3.13-slim AS runtime
WORKDIR /app

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

ENV UV_PROJECT_ENVIRONMENT=/app/.venv \
    UV_NO_CACHE=1 \
    HOST=0.0.0.0 \
    PORT=6969 \
    DB_PATH=/app/data/habits.db \
    FRONTEND_DIST=/app/frontend/dist \
    PYTHONUNBUFFERED=1

COPY backend/pyproject.toml backend/uv.lock /app/backend/
RUN cd /app/backend && uv sync --frozen --no-dev

COPY backend/app /app/backend/app
COPY --from=frontend-build /build/frontend/dist /app/frontend/dist

RUN mkdir -p /app/data && chown -R 1000:1000 /app/data /app/.venv

WORKDIR /app/backend
EXPOSE 6969

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD /app/.venv/bin/python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:6969/api/health', timeout=3)"

CMD ["/app/.venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "6969"]
