"""Comprehensive pytest suite for Habit Tracker LAN sync backend."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


def make_habit(habit_id: str, **overrides: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": habit_id,
        "title": habit_id,
        "color": "#22c55e",
        "type": "binary",
        "target_value": None,
        "unit": None,
        "schedule_type": "daily",
        "weekdays": [],
        "weekly_target": None,
        "reminder_enabled": False,
        "reminder_time": None,
        "archived": False,
        "created_at": "2026-12-01T08:00:00.000Z",
        "created_at_date": "2026-12-01",
        "updated_at": "2026-12-01T08:00:00.000Z",
        "deleted_at": None,
    }
    data.update(overrides)
    return data


def make_tag(tag_id: str, **overrides: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": tag_id,
        "name": tag_id,
        "default_excused": False,
        "updated_at": "2026-12-01T08:00:00.000Z",
        "deleted_at": None,
    }
    data.update(overrides)
    return data


def make_log(log_id: str, habit_id: str = "h1", date: str = "2026-12-19", **overrides: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": log_id,
        "habit_id": habit_id,
        "date": date,
        "status": "completed",
        "actual_value": None,
        "skip_tag_ids": [],
        "comment": None,
        "updated_at": "2026-12-19T08:00:00.000Z",
        "deleted_at": None,
    }
    data.update(overrides)
    return data


@pytest.fixture()
def dist_dir(tmp_path: Path) -> Path:
    root = tmp_path / "dist"
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text("<!doctype html><html><body>Habit Tracker</body></html>", encoding="utf-8")
    (root / "assets" / "index-abc.js").write_text("console.log('habit-lan');\n", encoding="utf-8")
    (root / "assets" / "style.css").write_text("body { margin: 0; }\n", encoding="utf-8")
    (root / "icon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'></svg>", encoding="utf-8")
    return root


@pytest.fixture()
def app_and_client(tmp_path: Path, dist_dir: Path):
    db_path = tmp_path / "data" / "habits.db"
    application = create_app(db_path=db_path, frontend_dist=dist_dir)
    with TestClient(application) as client:
        yield application, client


class TestHealthAndStorage:
    def test_sqlite_uses_wal_mode(self, app_and_client) -> None:
        application, _client = app_and_client
        assert application.state.db.get_journal_mode() == "wal"

    def test_health_endpoint(self, app_and_client) -> None:
        _application, client = app_and_client
        resp = client.get("/api/health")
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"
        assert isinstance(body["server_time"], str)
        assert body["server_time"].endswith("Z")


class TestSyncMerge:
    def test_two_clients_offline_edits_converge(self, app_and_client) -> None:
        _application, client = app_and_client

        # Client A creates habit h1, tag t1, log l1 while offline
        resp_a = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="Медитация", type="quantitative", target_value=20, unit="мин")],
                "skip_tags": [make_tag("tag-sleep", name="Недосып")],
                "habit_logs": [make_log("l1", habit_id="h1", date="2026-12-18", actual_value=20)],
            },
        )
        assert resp_a.status_code == 200

        # Client B creates habit h2, same default tag-sleep (same timestamp), log l2 while offline
        resp_b = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h2", title="Бег", schedule_type="weekdays", weekdays=[1, 3, 5])],
                "skip_tags": [make_tag("tag-sleep", name="Недосып")],
                "habit_logs": [make_log("l2", habit_id="h2", date="2026-12-18", status="skipped", skip_tag_ids=["tag-sleep"])],
            },
        )
        assert resp_b.status_code == 200
        body_b = resp_b.json()
        assert [h["id"] for h in body_b["habits"]] == ["h1", "h2"]
        assert [t["id"] for t in body_b["skip_tags"]] == ["tag-sleep"]
        assert [l["id"] for l in body_b["habit_logs"]] == ["l1", "l2"]

        # Client A syncs again with its original offline snapshot -> gets Client B's records too
        resp_a2 = client.post("/api/sync", json={"habits": [], "skip_tags": [], "habit_logs": []})
        assert resp_a2.status_code == 200
        body_a2 = resp_a2.json()
        assert body_a2["habits"] == body_b["habits"]
        assert body_a2["skip_tags"] == body_b["skip_tags"]
        assert body_a2["habit_logs"] == body_b["habit_logs"]

    def test_sync_is_idempotent(self, app_and_client) -> None:
        _application, client = app_and_client
        payload = {
            "habits": [make_habit("h1", title="Чтение")],
            "skip_tags": [make_tag("tag-sick", name="Болезнь", default_excused=True)],
            "habit_logs": [make_log("l1", habit_id="h1", date="2026-12-19", status="excused", skip_tag_ids=["tag-sick"], comment="Простуда")],
        }
        first = client.post("/api/sync", json=payload).json()
        second = client.post("/api/sync", json=payload).json()
        third = client.post("/api/sync", json=payload).json()

        for key in ("habits", "skip_tags", "habit_logs"):
            assert second[key] == first[key]
            assert third[key] == first[key]

    def test_lww_conflict_by_id_newer_wins_and_equal_keeps_existing(self, app_and_client) -> None:
        _application, client = app_and_client

        client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="V1", updated_at="2026-12-19T10:00:00.000Z")],
                "skip_tags": [],
                "habit_logs": [],
            },
        )

        # Older update ignored
        older = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="Stale", updated_at="2026-12-19T09:59:59.999Z")],
                "skip_tags": [],
                "habit_logs": [],
            },
        ).json()
        assert older["habits"][0]["title"] == "V1"

        # Equal timestamp keeps existing (SPEC section 5)
        equal = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="EqualAttempt", updated_at="2026-12-19T10:00:00Z")],
                "skip_tags": [],
                "habit_logs": [],
            },
        ).json()
        assert equal["habits"][0]["title"] == "V1"

        # Newer timestamp (with ms vs without ms) overwrites
        newer = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="V2", updated_at="2026-12-19T10:00:00.500Z")],
                "skip_tags": [],
                "habit_logs": [],
            },
        ).json()
        assert newer["habits"][0]["title"] == "V2"
        assert newer["habits"][0]["updated_at"] == "2026-12-19T10:00:00.500Z"

    def test_habit_log_collision_by_habit_id_and_date_newer_wins(self, app_and_client) -> None:
        """SPEC 4.3 Case 9: Client A & B create logs for same (habit_id, date) with different ids."""
        _application, client = app_and_client

        # Client A syncs first
        client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1")],
                "skip_tags": [],
                "habit_logs": [
                    make_log(
                        "log-a",
                        habit_id="h1",
                        date="2026-12-19",
                        status="skipped",
                        updated_at="2026-12-19T10:00:00.000Z",
                    )
                ],
            },
        )

        # Client B syncs newer log for same (h1, 2026-12-19) with different id
        resp_b = client.post(
            "/api/sync",
            json={
                "habits": [],
                "skip_tags": [],
                "habit_logs": [
                    make_log(
                        "log-b",
                        habit_id="h1",
                        date="2026-12-19",
                        status="completed",
                        updated_at="2026-12-19T10:05:00.000Z",
                    )
                ],
            },
        ).json()

        server_time = resp_b["server_time"]
        logs_by_id = {l["id"]: l for l in resp_b["habit_logs"]}
        assert set(logs_by_id.keys()) == {"log-a", "log-b"}

        assert logs_by_id["log-b"]["deleted_at"] is None
        assert logs_by_id["log-b"]["status"] == "completed"
        assert logs_by_id["log-b"]["updated_at"] == "2026-12-19T10:05:00.000Z"

        assert logs_by_id["log-a"]["deleted_at"] == server_time
        assert logs_by_id["log-a"]["updated_at"] == server_time

        # Repeat sync must NOT alter the tombstone timestamp
        resp_repeat = client.post("/api/sync", json={"habits": [], "skip_tags": [], "habit_logs": []}).json()
        repeat_by_id = {l["id"]: l for l in resp_repeat["habit_logs"]}
        assert repeat_by_id["log-a"]["deleted_at"] == server_time
        assert repeat_by_id["log-b"]["deleted_at"] is None

    def test_habit_log_collision_tie_breaks_by_lex_larger_id(self, app_and_client) -> None:
        _application, client = app_and_client
        same_ts = "2026-12-19T10:00:00.000Z"

        resp = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1")],
                "skip_tags": [],
                "habit_logs": [
                    make_log("aaa", habit_id="h1", date="2026-12-19", updated_at=same_ts, status="skipped"),
                    make_log("zzz", habit_id="h1", date="2026-12-19", updated_at=same_ts, status="completed"),
                    make_log("mmm", habit_id="h1", date="2026-12-19", updated_at=same_ts, status="excused"),
                ],
            },
        ).json()

        logs_by_id = {l["id"]: l for l in resp["habit_logs"]}
        assert logs_by_id["zzz"]["deleted_at"] is None
        assert logs_by_id["aaa"]["deleted_at"] == resp["server_time"]
        assert logs_by_id["mmm"]["deleted_at"] == resp["server_time"]

    def test_already_deleted_log_does_not_collide_with_active_log(self, app_and_client) -> None:
        _application, client = app_and_client

        resp = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1")],
                "skip_tags": [],
                "habit_logs": [
                    make_log(
                        "old-deleted",
                        habit_id="h1",
                        date="2026-12-19",
                        updated_at="2026-12-19T12:00:00.000Z",
                        deleted_at="2026-12-19T12:00:00.000Z",
                    ),
                    make_log(
                        "live",
                        habit_id="h1",
                        date="2026-12-19",
                        updated_at="2026-12-19T09:00:00.000Z",
                        deleted_at=None,
                    ),
                ],
            },
        ).json()

        logs_by_id = {l["id"]: l for l in resp["habit_logs"]}
        assert logs_by_id["live"]["deleted_at"] is None
        assert logs_by_id["old-deleted"]["deleted_at"] == "2026-12-19T12:00:00.000Z"

    def test_soft_deletion_sync_and_tombstone_protection(self, app_and_client) -> None:
        """SPEC 4.3 Case 10: Deletion at T2 beats stale live update at T1 < T2."""
        _application, client = app_and_client
        t1 = "2026-12-19T09:00:00.000Z"
        t2 = "2026-12-19T10:00:00.000Z"
        t3 = "2026-12-19T11:00:00.000Z"

        # Client A deletes habit and tag at T2
        resp_a = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="Бег", updated_at=t2, deleted_at=t2)],
                "skip_tags": [make_tag("tag-1", name="Старый", updated_at=t2, deleted_at=t2)],
                "habit_logs": [],
            },
        ).json()
        assert resp_a["habits"][0]["deleted_at"] == t2
        assert resp_a["skip_tags"][0]["deleted_at"] == t2

        # Client B pushes stale live versions at T1 < T2 -> remain deleted
        resp_b = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="Бег утром", updated_at=t1, deleted_at=None)],
                "skip_tags": [make_tag("tag-1", name="Живой", updated_at=t1, deleted_at=None)],
                "habit_logs": [],
            },
        ).json()
        assert resp_b["habits"][0]["deleted_at"] == t2
        assert resp_b["habits"][0]["title"] == "Бег"
        assert resp_b["skip_tags"][0]["deleted_at"] == t2

        # Explicit resurrection at T3 > T2 restores the habit
        resp_restore = client.post(
            "/api/sync",
            json={
                "habits": [make_habit("h1", title="Бег вернулся", updated_at=t3, deleted_at=None)],
                "skip_tags": [],
                "habit_logs": [],
            },
        ).json()
        assert resp_restore["habits"][0]["deleted_at"] is None
        assert resp_restore["habits"][0]["title"] == "Бег вернулся"


class TestCORS:
    def test_cors_preflight_allows_app_localhost(self, app_and_client) -> None:
        _application, client = app_and_client
        resp = client.options(
            "/api/sync",
            headers={
                "Origin": "app://localhost",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert resp.status_code == 200
        assert resp.headers.get("access-control-allow-origin") == "app://localhost"
        allow_methods = resp.headers.get("access-control-allow-methods", "")
        assert "POST" in allow_methods
        assert "GET" in allow_methods

    def test_cors_allows_app_localhost_and_lan_origins(self, app_and_client) -> None:
        _application, client = app_and_client
        allowed_origins = [
            "app://localhost",
            "http://localhost:5173",
            "http://127.0.0.1:8765",
            "http://192.168.1.50:8765",
            "http://10.0.0.12:3000",
            "http://172.16.5.9:8765",
        ]
        for origin in allowed_origins:
            resp = client.get("/api/health", headers={"Origin": origin})
            assert resp.status_code == 200
            assert resp.headers.get("access-control-allow-origin") == origin

    def test_cors_rejects_external_origin(self, app_and_client) -> None:
        _application, client = app_and_client
        resp = client.get("/api/health", headers={"Origin": "https://evil.example.com"})
        assert resp.status_code == 200
        assert "access-control-allow-origin" not in resp.headers


class TestUIBundleAndStatic:
    def test_manifest_lists_files_with_valid_sha256_and_bundle_hash(
        self, app_and_client, dist_dir: Path
    ) -> None:
        _application, client = app_and_client
        resp = client.get("/api/ui-bundle/manifest.json")
        assert resp.status_code == 200
        manifest = resp.json()

        files = manifest["files"]
        paths = [f["path"] for f in files]
        assert paths == [
            "assets/index-abc.js",
            "assets/style.css",
            "icon.svg",
            "index.html",
        ]

        # Verify each file hash, size, and downloadable content
        for entry in files:
            disk_bytes = (dist_dir / entry["path"]).read_bytes()
            expected_sha = hashlib.sha256(disk_bytes).hexdigest()
            assert entry["size"] == len(disk_bytes)
            assert entry["sha256"] == expected_sha

            dl = client.get(f"/api/ui-bundle/{entry['path']}")
            assert dl.status_code == 200
            assert hashlib.sha256(dl.content).hexdigest() == expected_sha

        expected_summary = "\n".join(f"{f['path']}:{f['sha256']}" for f in files)
        expected_bundle_hash = hashlib.sha256(expected_summary.encode("utf-8")).hexdigest()
        assert manifest["bundle_hash"] == expected_bundle_hash

    def test_ui_bundle_blocks_path_traversal_and_symlinks(
        self, app_and_client, tmp_path: Path, dist_dir: Path
    ) -> None:
        _application, client = app_and_client
        secret = tmp_path / "secret.txt"
        secret.write_text("TOP-SECRET", encoding="utf-8")

        # Symlink inside dist pointing outside dist
        symlink_path = dist_dir / "escape.txt"
        symlink_path.symlink_to(secret)

        traversal_paths = [
            "../secret.txt",
            "%2e%2e%2fsecret.txt",
            "%2e%2e/secret.txt",
            "assets/../../secret.txt",
            "assets/%2e%2e/%2e%2e/secret.txt",
            "..%5csecret.txt",
            "escape.txt",
        ]
        for rel in traversal_paths:
            resp = client.get(f"/api/ui-bundle/{rel}")
            assert resp.status_code in (403, 404), f"Unexpected status {resp.status_code} for {rel}"
            assert "TOP-SECRET" not in resp.text

        # Explicitly encoded traversal must return 403
        for encoded in ("%2e%2e%2fsecret.txt", "assets/%2e%2e/%2e%2e/secret.txt", "..%5csecret.txt", "escape.txt"):
            resp = client.get(f"/api/ui-bundle/{encoded}")
            assert resp.status_code == 403, f"Expected 403 for {encoded}, got {resp.status_code}"

        # Valid non-existent relative file returns 404
        assert client.get("/api/ui-bundle/assets/missing.js").status_code == 404

    def test_manifest_excludes_symlinks_pointing_outside_dist(
        self, app_and_client, tmp_path: Path, dist_dir: Path
    ) -> None:
        _application, client = app_and_client
        secret = tmp_path / "secret.txt"
        secret.write_text("TOP-SECRET", encoding="utf-8")
        (dist_dir / "escape.txt").symlink_to(secret)

        manifest = client.get("/api/ui-bundle/manifest.json").json()
        assert "escape.txt" not in [f["path"] for f in manifest["files"]]

    def test_serves_static_frontend_dist_on_root(self, app_and_client) -> None:
        _application, client = app_and_client

        root = client.get("/")
        assert root.status_code == 200
        assert "Habit Tracker" in root.text
        assert "text/html" in root.headers["content-type"]

        js = client.get("/assets/index-abc.js")
        assert js.status_code == 200
        assert "console.log('habit-lan')" in js.text
        assert "javascript" in js.headers["content-type"]

        assert client.get("/api/does-not-exist").status_code == 404

    def test_missing_frontend_dist_returns_404_without_crashing(self, tmp_path: Path) -> None:
        app = create_app(
            db_path=tmp_path / "data" / "habits.db",
            frontend_dist=tmp_path / "non-existent-dist",
        )
        with TestClient(app) as client:
            assert client.get("/api/health").status_code == 200
            assert client.get("/api/ui-bundle/manifest.json").status_code == 404
            assert client.get("/").status_code == 404
