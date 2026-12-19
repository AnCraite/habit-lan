"""Server-side LWW merge logic for habits, skip tags, and habit logs."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Mapping

Record = dict[str, Any]


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format with milliseconds (trailing Z)."""
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _parse_iso_timestamp(value: str) -> datetime | None:
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compare_timestamps(a: str, b: str) -> int:
    """Compare two UTC ISO-8601 timestamps.

    Returns -1 if a < b, 0 if equal, 1 if a > b.
    Parses datetimes first so formats with/without milliseconds compare identically;
    falls back to lexicographical comparison only if parsing fails.
    """
    dt_a = _parse_iso_timestamp(a)
    dt_b = _parse_iso_timestamp(b)
    if dt_a is not None and dt_b is not None:
        if dt_a < dt_b:
            return -1
        if dt_a > dt_b:
            return 1
        return 0
    if a < b:
        return -1
    if a > b:
        return 1
    return 0


def clone_record(record: Mapping[str, Any]) -> Record:
    """Deep-copy JSON list fields without mutating caller objects."""
    copied = dict(record)
    if "weekdays" in copied and copied["weekdays"] is not None:
        copied["weekdays"] = list(copied["weekdays"])
    if "skip_tag_ids" in copied and copied["skip_tag_ids"] is not None:
        copied["skip_tag_ids"] = list(copied["skip_tag_ids"])
    return copied


def merge_by_id(
    existing: list[Record],
    incoming: list[Record],
) -> list[Record]:
    """LWW merge by primary key `id`:
    - incoming overwrites existing strictly when incoming.updated_at > existing.updated_at;
    - when timestamps are equal, existing wins (SPEC section 5).
    """
    by_id: dict[str, Record] = {}

    for rec in existing:
        rec_id = rec["id"]
        prev = by_id.get(rec_id)
        if prev is None or compare_timestamps(rec["updated_at"], prev["updated_at"]) > 0:
            by_id[rec_id] = clone_record(rec)

    for rec in incoming:
        rec_id = rec["id"]
        prev = by_id.get(rec_id)
        if prev is None or compare_timestamps(rec["updated_at"], prev["updated_at"]) > 0:
            by_id[rec_id] = clone_record(rec)

    return list(by_id.values())


def is_winning_log(candidate: Record, current: Record) -> bool:
    """Return True if candidate beats current on a (habit_id, date) collision.

    Rule (SPEC section 5): larger updated_at wins; on tie, lexicographically larger id wins.
    """
    cmp = compare_timestamps(candidate["updated_at"], current["updated_at"])
    if cmp != 0:
        return cmp > 0
    return candidate["id"] > current["id"]


def resolve_habit_log_collisions(
    logs: list[Record],
    server_time: str,
) -> list[Record]:
    """Resolve collisions among active (deleted_at IS NULL) logs sharing (habit_id, date).

    Winner stays active; losers receive deleted_at = server_time and updated_at = server_time.
    """
    result = [clone_record(log) for log in logs]
    winners_by_key: dict[tuple[str, str], int] = {}

    for idx, log in enumerate(result):
        if log.get("deleted_at") is not None:
            continue

        key = (log["habit_id"], log["date"])
        prev_idx = winners_by_key.get(key)
        if prev_idx is None:
            winners_by_key[key] = idx
            continue

        prev_winner = result[prev_idx]
        if is_winning_log(log, prev_winner):
            prev_winner["deleted_at"] = server_time
            prev_winner["updated_at"] = server_time
            winners_by_key[key] = idx
        else:
            log["deleted_at"] = server_time
            log["updated_at"] = server_time

    return result


def merge_sync_state(
    existing_habits: list[Record],
    existing_skip_tags: list[Record],
    existing_habit_logs: list[Record],
    incoming_habits: list[Record],
    incoming_skip_tags: list[Record],
    incoming_habit_logs: list[Record],
    server_time: str,
) -> tuple[list[Record], list[Record], list[Record]]:
    """Merge all three sync tables and resolve habit_logs collisions."""
    merged_habits = merge_by_id(existing_habits, incoming_habits)
    merged_skip_tags = merge_by_id(existing_skip_tags, incoming_skip_tags)
    merged_logs_by_id = merge_by_id(existing_habit_logs, incoming_habit_logs)
    merged_logs = resolve_habit_log_collisions(merged_logs_by_id, server_time)
    return merged_habits, merged_skip_tags, merged_logs
