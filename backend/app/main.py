"""FastAPI application for Habit Tracker LAN sync and UI bundle distribution."""

from __future__ import annotations

import hashlib
import mimetypes
import os
from contextlib import asynccontextmanager
from pathlib import Path, PurePosixPath
from typing import Literal
from urllib.parse import unquote

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.db import Database
from app.merge import utc_now_iso

CORS_ORIGIN_REGEX = (
    r"^(app://localhost|https?://(localhost|127\.0\.0\.1|"
    r"192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|"
    r"172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?)$"
)

MIME_OVERRIDES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


class HabitPayload(BaseModel):
    id: str
    title: str
    color: str
    type: Literal["binary", "quantitative"]
    target_value: float | None = None
    unit: str | None = None
    schedule_type: Literal["daily", "weekdays", "weekly_target"]
    weekdays: list[int] = Field(default_factory=list)
    weekly_target: int | None = None
    reminder_enabled: bool = False
    reminder_time: str | None = None
    archived: bool = False
    created_at: str
    created_at_date: str
    updated_at: str
    deleted_at: str | None = None


class SkipTagPayload(BaseModel):
    id: str
    name: str
    default_excused: bool = False
    updated_at: str
    deleted_at: str | None = None


class HabitLogPayload(BaseModel):
    id: str
    habit_id: str
    date: str
    status: Literal["completed", "skipped", "excused"]
    actual_value: float | None = None
    skip_tag_ids: list[str] = Field(default_factory=list)
    comment: str | None = None
    updated_at: str
    deleted_at: str | None = None


class SyncRequest(BaseModel):
    habits: list[HabitPayload] = Field(default_factory=list)
    skip_tags: list[SkipTagPayload] = Field(default_factory=list)
    habit_logs: list[HabitLogPayload] = Field(default_factory=list)


class SyncResponse(BaseModel):
    server_time: str
    habits: list[HabitPayload]
    skip_tags: list[SkipTagPayload]
    habit_logs: list[HabitLogPayload]


class BundleFileEntry(BaseModel):
    path: str
    sha256: str
    size: int


class BundleManifest(BaseModel):
    bundle_hash: str
    files: list[BundleFileEntry]


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(65536)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def _media_type_for(path: Path) -> str | None:
    suffix = path.suffix.lower()
    if suffix in MIME_OVERRIDES:
        return MIME_OVERRIDES[suffix]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed


def _resolve_dist_file(dist_root: Path, requested_path: str) -> Path:
    """Resolve a user-supplied relative path safely inside dist_root.

    Raises HTTPException(403) on path traversal attempts and HTTPException(404)
    when the target file does not exist.
    """
    decoded = unquote(requested_path)
    if (
        not decoded
        or "\x00" in decoded
        or "\\" in decoded
        or decoded.startswith("/")
    ):
        raise HTTPException(status_code=403, detail="Invalid file path")

    posix_parts = PurePosixPath(decoded).parts
    if any(part == ".." for part in posix_parts):
        raise HTTPException(status_code=403, detail="Path traversal forbidden")

    resolved_root = dist_root.resolve()
    candidate = (resolved_root / decoded).resolve()

    if not candidate.is_relative_to(resolved_root):
        raise HTTPException(status_code=403, detail="Path traversal forbidden")

    if not candidate.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    return candidate


def _build_manifest(dist_root: Path) -> BundleManifest:
    resolved_root = dist_root.resolve()
    if not resolved_root.is_dir():
        raise HTTPException(status_code=404, detail="Frontend dist directory not found")

    entries: list[BundleFileEntry] = []
    for item in resolved_root.rglob("*"):
        if not item.is_file():
            continue
        resolved_item = item.resolve()
        if not resolved_item.is_relative_to(resolved_root):
            continue
        rel_path = item.relative_to(resolved_root).as_posix()
        entries.append(
            BundleFileEntry(
                path=rel_path,
                sha256=_sha256_file(resolved_item),
                size=resolved_item.stat().st_size,
            )
        )

    entries.sort(key=lambda entry: entry.path)
    summary = "\n".join(f"{entry.path}:{entry.sha256}" for entry in entries)
    bundle_hash = hashlib.sha256(summary.encode("utf-8")).hexdigest()
    return BundleManifest(bundle_hash=bundle_hash, files=entries)


def create_app(
    db_path: str | Path | None = None,
    frontend_dist: str | Path | None = None,
) -> FastAPI:
    resolved_db_path = Path(
        db_path if db_path is not None else os.environ.get("DB_PATH", "./data/habits.db")
    )
    resolved_frontend_dist = Path(
        frontend_dist
        if frontend_dist is not None
        else os.environ.get("FRONTEND_DIST", "../frontend/dist")
    )

    database = Database(resolved_db_path)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        database.init_schema()
        yield

    application = FastAPI(title="Habit Tracker LAN Sync", lifespan=lifespan)
    application.state.db = database
    application.state.frontend_dist = resolved_frontend_dist

    application.add_middleware(
        CORSMiddleware,
        allow_origin_regex=CORS_ORIGIN_REGEX,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    @application.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "server_time": utc_now_iso()}

    @application.post("/api/sync", response_model=SyncResponse)
    def sync(payload: SyncRequest) -> SyncResponse:
        server_time = utc_now_iso()
        merged_habits, merged_skip_tags, merged_habit_logs = database.sync(
            incoming_habits=[item.model_dump() for item in payload.habits],
            incoming_skip_tags=[item.model_dump() for item in payload.skip_tags],
            incoming_habit_logs=[item.model_dump() for item in payload.habit_logs],
            server_time=server_time,
        )
        return SyncResponse(
            server_time=server_time,
            habits=merged_habits,
            skip_tags=merged_skip_tags,
            habit_logs=merged_habit_logs,
        )

    @application.get("/api/ui-bundle/manifest.json", response_model=BundleManifest)
    def ui_bundle_manifest() -> BundleManifest:
        return _build_manifest(resolved_frontend_dist)

    @application.get("/api/ui-bundle/{file_path:path}")
    def ui_bundle_file(file_path: str) -> FileResponse:
        target = _resolve_dist_file(resolved_frontend_dist, file_path)
        return FileResponse(target, media_type=_media_type_for(target))

    @application.get("/")
    def serve_root() -> FileResponse:
        target = _resolve_dist_file(resolved_frontend_dist, "index.html")
        return FileResponse(target, media_type=_media_type_for(target))

    @application.get("/{file_path:path}")
    def serve_static(file_path: str) -> FileResponse:
        if file_path == "api" or file_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        target = _resolve_dist_file(resolved_frontend_dist, file_path)
        return FileResponse(target, media_type=_media_type_for(target))

    return application


app = create_app()


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8765"))
    uvicorn.run("app.main:app", host=host, port=port, reload=False)
