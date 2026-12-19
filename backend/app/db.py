"""SQLite database schema, WAL configuration, and transactional sync storage."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from app.merge import merge_sync_state

Record = dict[str, Any]

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    color TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('binary', 'quantitative')),
    target_value REAL,
    unit TEXT,
    schedule_type TEXT NOT NULL CHECK (schedule_type IN ('daily', 'weekdays', 'weekly_target')),
    weekdays TEXT NOT NULL,
    weekly_target INTEGER,
    reminder_enabled INTEGER NOT NULL,
    reminder_time TEXT,
    archived INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    created_at_date TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS skip_tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    default_excused INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS habit_logs (
    id TEXT PRIMARY KEY,
    habit_id TEXT NOT NULL,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('completed', 'skipped', 'excused')),
    actual_value REAL,
    skip_tag_ids TEXT NOT NULL,
    comment TEXT,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_date
    ON habit_logs (habit_id, date);
"""


def _row_to_habit(row: sqlite3.Row) -> Record:
    return {
        "id": row["id"],
        "title": row["title"],
        "color": row["color"],
        "type": row["type"],
        "target_value": row["target_value"],
        "unit": row["unit"],
        "schedule_type": row["schedule_type"],
        "weekdays": json.loads(row["weekdays"]),
        "weekly_target": row["weekly_target"],
        "reminder_enabled": bool(row["reminder_enabled"]),
        "reminder_time": row["reminder_time"],
        "archived": bool(row["archived"]),
        "created_at": row["created_at"],
        "created_at_date": row["created_at_date"],
        "updated_at": row["updated_at"],
        "deleted_at": row["deleted_at"],
    }


def _row_to_skip_tag(row: sqlite3.Row) -> Record:
    return {
        "id": row["id"],
        "name": row["name"],
        "default_excused": bool(row["default_excused"]),
        "updated_at": row["updated_at"],
        "deleted_at": row["deleted_at"],
    }


def _row_to_habit_log(row: sqlite3.Row) -> Record:
    return {
        "id": row["id"],
        "habit_id": row["habit_id"],
        "date": row["date"],
        "status": row["status"],
        "actual_value": row["actual_value"],
        "skip_tag_ids": json.loads(row["skip_tag_ids"]),
        "comment": row["comment"],
        "updated_at": row["updated_at"],
        "deleted_at": row["deleted_at"],
    }


class Database:
    """Thin parameterized SQLite wrapper configured in WAL mode."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(
            str(self.db_path),
            timeout=10.0,
            isolation_level=None,  # explicit BEGIN IMMEDIATE / COMMIT / ROLLBACK
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        return conn

    def init_schema(self) -> None:
        conn = self._connect()
        try:
            conn.executescript(SCHEMA_SQL)
        finally:
            conn.close()

    def get_journal_mode(self) -> str:
        conn = self._connect()
        try:
            row = conn.execute("PRAGMA journal_mode;").fetchone()
            return str(row[0]).lower() if row else ""
        finally:
            conn.close()

    def sync(
        self,
        incoming_habits: list[Record],
        incoming_skip_tags: list[Record],
        incoming_habit_logs: list[Record],
        server_time: str,
    ) -> tuple[list[Record], list[Record], list[Record]]:
        """Perform full LWW merge and collision resolution in one atomic transaction."""
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE;")

            existing_habits = [
                _row_to_habit(row)
                for row in conn.execute("SELECT * FROM habits ORDER BY id;").fetchall()
            ]
            existing_skip_tags = [
                _row_to_skip_tag(row)
                for row in conn.execute("SELECT * FROM skip_tags ORDER BY id;").fetchall()
            ]
            existing_habit_logs = [
                _row_to_habit_log(row)
                for row in conn.execute(
                    "SELECT * FROM habit_logs ORDER BY id;"
                ).fetchall()
            ]

            merged_habits, merged_skip_tags, merged_habit_logs = merge_sync_state(
                existing_habits=existing_habits,
                existing_skip_tags=existing_skip_tags,
                existing_habit_logs=existing_habit_logs,
                incoming_habits=incoming_habits,
                incoming_skip_tags=incoming_skip_tags,
                incoming_habit_logs=incoming_habit_logs,
                server_time=server_time,
            )

            existing_habit_map = {h["id"]: h for h in existing_habits}
            for habit in merged_habits:
                if existing_habit_map.get(habit["id"]) == habit:
                    continue
                conn.execute(
                    """
                    INSERT INTO habits (
                        id, title, color, type, target_value, unit,
                        schedule_type, weekdays, weekly_target,
                        reminder_enabled, reminder_time, archived,
                        created_at, created_at_date, updated_at, deleted_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        title = excluded.title,
                        color = excluded.color,
                        type = excluded.type,
                        target_value = excluded.target_value,
                        unit = excluded.unit,
                        schedule_type = excluded.schedule_type,
                        weekdays = excluded.weekdays,
                        weekly_target = excluded.weekly_target,
                        reminder_enabled = excluded.reminder_enabled,
                        reminder_time = excluded.reminder_time,
                        archived = excluded.archived,
                        created_at = excluded.created_at,
                        created_at_date = excluded.created_at_date,
                        updated_at = excluded.updated_at,
                        deleted_at = excluded.deleted_at
                    """,
                    (
                        habit["id"],
                        habit["title"],
                        habit["color"],
                        habit["type"],
                        habit["target_value"],
                        habit["unit"],
                        habit["schedule_type"],
                        json.dumps(habit["weekdays"], ensure_ascii=False),
                        habit["weekly_target"],
                        int(bool(habit["reminder_enabled"])),
                        habit["reminder_time"],
                        int(bool(habit["archived"])),
                        habit["created_at"],
                        habit["created_at_date"],
                        habit["updated_at"],
                        habit["deleted_at"],
                    ),
                )

            existing_tag_map = {t["id"]: t for t in existing_skip_tags}
            for tag in merged_skip_tags:
                if existing_tag_map.get(tag["id"]) == tag:
                    continue
                conn.execute(
                    """
                    INSERT INTO skip_tags (
                        id, name, default_excused, updated_at, deleted_at
                    ) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        default_excused = excluded.default_excused,
                        updated_at = excluded.updated_at,
                        deleted_at = excluded.deleted_at
                    """,
                    (
                        tag["id"],
                        tag["name"],
                        int(bool(tag["default_excused"])),
                        tag["updated_at"],
                        tag["deleted_at"],
                    ),
                )

            existing_log_map = {l["id"]: l for l in existing_habit_logs}
            for log in merged_habit_logs:
                if existing_log_map.get(log["id"]) == log:
                    continue
                conn.execute(
                    """
                    INSERT INTO habit_logs (
                        id, habit_id, date, status, actual_value,
                        skip_tag_ids, comment, updated_at, deleted_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        habit_id = excluded.habit_id,
                        date = excluded.date,
                        status = excluded.status,
                        actual_value = excluded.actual_value,
                        skip_tag_ids = excluded.skip_tag_ids,
                        comment = excluded.comment,
                        updated_at = excluded.updated_at,
                        deleted_at = excluded.deleted_at
                    """,
                    (
                        log["id"],
                        log["habit_id"],
                        log["date"],
                        log["status"],
                        log["actual_value"],
                        json.dumps(log["skip_tag_ids"], ensure_ascii=False),
                        log["comment"],
                        log["updated_at"],
                        log["deleted_at"],
                    ),
                )

            conn.execute("COMMIT;")

            merged_habits.sort(key=lambda r: r["id"])
            merged_skip_tags.sort(key=lambda r: r["id"])
            merged_habit_logs.sort(key=lambda r: r["id"])
            return merged_habits, merged_skip_tags, merged_habit_logs
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK;")
            raise
        finally:
            conn.close()
