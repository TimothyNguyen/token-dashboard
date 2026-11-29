"""Per-tool session and message counts on the usage payload.

A tool's coverage is two numbers: how many agent sessions it ran, and how many
messages/turns those sessions produced. Messages were already counted per entry;
sessions cannot be, because every message of one session repeats that session's
id and one session may use several models — so the session count is a set per
source, never a sum over model rows. These tests pin the counting rules at the
two aggregation seams (live entries and the persistent store) and the shape the
API hands the dashboard.
"""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone

import pytest

from token_dashboard import compute
from token_dashboard.compute import _merge_parsed_usage, compute_usage, parse_entries_json
from token_dashboard.usage_store import SCHEMA_VERSION, UsageEntryStore

BASE_MS = 1_767_000_000_000


def _entry(source: str, session_id: str | None, *, model: str = "model-a", ts_offset: int = 0, **overrides) -> dict:
    entry = {
        "source": source,
        "model": model,
        "provider": "provider-a",
        "input": 10,
        "output": 5,
        "cacheRead": 0,
        "cacheWrite": 0,
        "reasoning": 0,
        "cost": 0.0,
        "timestamp": BASE_MS + ts_offset,
    }
    if session_id is not None:
        entry["_session_id"] = session_id
    entry.update(overrides)
    return entry


# --- live entries -------------------------------------------------------------


def test_sessions_count_distinct_ids_per_source_not_rows() -> None:
    """Three messages of two sessions are two sessions, and one model switch
    inside a session must not make it two."""
    data = {
        "entries": [
            _entry("pi_agent", "session-1", ts_offset=0),
            _entry("pi_agent", "session-1", ts_offset=1_000),
            _entry("pi_agent", "session-1", model="model-b", ts_offset=2_000),
            _entry("pi_agent", "session-2", ts_offset=3_000),
        ]
    }

    result = parse_entries_json(data)

    assert result["apps"]["pi_agent"]["sessions"] == 2
    assert result["apps"]["pi_agent"]["messages"] == 4
    assert result["total_sessions"] == 2


def test_a_session_is_not_shared_between_sources() -> None:
    """Two tools that name a session identically are still two sessions."""
    data = {
        "entries": [
            _entry("opencode", "shared-id"),
            _entry("pi_agent", "shared-id"),
        ]
    }

    result = parse_entries_json(data)

    assert result["apps"]["opencode"]["sessions"] == 1
    assert result["apps"]["pi_agent"]["sessions"] == 1
    assert result["total_sessions"] == 2


def test_a_source_without_session_identity_reports_none_not_zero() -> None:
    """A parser that attaches no session id has an unmeasured count; the UI reads
    an absent key as an em dash, and a zero would claim "no sessions ran"."""
    data = {"entries": [_entry("amp", None), _entry("amp", None, ts_offset=1_000)]}

    result = parse_entries_json(data)

    assert "sessions" not in result["apps"]["amp"]
    assert result["apps"]["amp"]["messages"] == 2
    assert result["total_sessions"] == 0


def test_merged_parts_add_their_per_source_sessions() -> None:
    """The store and the live parsers are disjoint in source, so the two halves
    of one window add up without counting a session twice."""
    stored = {
        "apps": {"codex": {"tokens": 0, "sessions": 3}},
        "all_models": [
            {"source": "codex", "name": "model-a", "tokens": 10, "messages": 4, "cost": 0.0},
        ],
    }
    live = {
        "apps": {"opencode": {"tokens": 0, "sessions": 2}},
        "all_models": [
            {"source": "opencode", "name": "model-a", "tokens": 10, "messages": 2, "cost": 0.0},
        ],
    }

    merged = _merge_parsed_usage([stored, live])

    assert merged["apps"]["codex"]["sessions"] == 3
    assert merged["apps"]["opencode"]["sessions"] == 2
    assert merged["total_sessions"] == 5


# --- persistent store ---------------------------------------------------------


def test_store_counts_sessions_across_model_groups() -> None:
    """Rows are grouped per model in SQL, so the count has to come from its own
    DISTINCT query or a two-model session would be counted twice."""
    store = UsageEntryStore()
    store.sync_source(
        "pi_agent",
        "signature-1",
        lambda: [
            _entry("pi_agent", "session-1", ts_offset=0),
            _entry("pi_agent", "session-1", model="model-b", ts_offset=1_000),
            _entry("pi_agent", "session-2", ts_offset=2_000),
        ],
    )

    result = store.aggregate_entries(sources=["pi_agent"])

    assert result["apps"]["pi_agent"]["sessions"] == 2
    assert result["apps"]["pi_agent"]["messages"] == 3
    assert result["total_sessions"] == 2


def test_store_window_limits_the_session_count() -> None:
    """A session older than the window is not part of this period's coverage."""
    store = UsageEntryStore()
    store.sync_source(
        "pi_agent",
        "signature-1",
        lambda: [
            _entry("pi_agent", "session-old", ts_offset=0),
            _entry("pi_agent", "session-new", ts_offset=2 * 86_400_000),
        ],
    )

    result = store.aggregate_entries(
        sources=["pi_agent"],
        since=datetime.fromtimestamp((BASE_MS + 86_400_000) / 1000, timezone.utc),
    )

    assert result["apps"]["pi_agent"]["sessions"] == 1
    assert result["total_sessions"] == 1


def test_store_rows_without_session_identity_leave_the_source_absent() -> None:
    store = UsageEntryStore()
    store.sync_source("amp", "signature-1", lambda: [_entry("amp", None)])

    result = store.aggregate_entries(sources=["amp"])

    assert "sessions" not in result["apps"]["amp"]
    assert result["apps"]["amp"]["messages"] == 1
    assert result["total_sessions"] == 0


# --- API payload --------------------------------------------------------------


@pytest.fixture()
def _stub_period(monkeypatch):
    """Point compute_usage at one window of fixture data."""

    def stub(tools_payload: dict, openclaw_payload: dict) -> None:
        monkeypatch.setattr(
            compute, "resolve_period", lambda *args, **kwargs: {"from": "2026-01-01", "to": "2026-01-01"}
        )
        monkeypatch.setattr(compute, "get_tools_data", lambda period: tools_payload)
        monkeypatch.setattr(compute, "get_openclaw_data", lambda period: openclaw_payload)

    return stub


def test_usage_payload_carries_counts_next_to_the_totals(_stub_period) -> None:
    coding = parse_entries_json(
        {
            "entries": [
                _entry("opencode", "session-1"),
                _entry("opencode", "session-2"),
                _entry("pi_agent", "session-9", ts_offset=1_000),
            ]
        }
    )
    _stub_period(
        coding,
        {
            "total_tokens": 0,
            "total_cost": 0.0,
            "total_messages": 0,
            "models": {},
            "sparkline": None,
        },
    )

    payload = compute_usage("today")

    assert payload["by_tool"]["opencode"]["sessions"] == 2
    assert payload["by_tool"]["opencode"]["messages"] == 2
    assert payload["by_tool"]["pi_agent"]["sessions"] == 1
    assert payload["total_sessions"] == 3
    assert payload["total_messages"] == 3


def test_a_tool_without_measured_sessions_stays_null(_stub_period) -> None:
    coding = parse_entries_json({"entries": [_entry("amp", None)]})
    _stub_period(
        coding,
        {"total_tokens": 0, "total_cost": 0.0, "total_messages": 0, "models": {}, "sparkline": None},
    )

    payload = compute_usage("today")

    assert payload["by_tool"]["amp"]["sessions"] is None
    assert payload["by_tool"]["amp"]["messages"] == 1
    assert payload["total_sessions"] == 0


def test_store_month_buckets_keep_the_session_count() -> None:
    """Monthly buckets replace the statement *and* its bindings, so the session
    count has to be read with the window it was built for, not the buckets'."""
    january = datetime(2026, 1, 5, tzinfo=timezone.utc)
    february = datetime(2026, 2, 5, tzinfo=timezone.utc)
    store = UsageEntryStore()
    store.sync_source(
        "pi_agent",
        "signature-1",
        lambda: [
            _entry("pi_agent", "session-jan", ts_offset=0, timestamp=int(january.timestamp() * 1000)),
            _entry(
                "pi_agent",
                "session-feb",
                ts_offset=1_000,
                timestamp=int(february.timestamp() * 1000),
            ),
        ],
    )

    result = store.aggregate_entries(
        sources=["pi_agent"],
        since=datetime(2026, 1, 1, tzinfo=timezone.utc),
        until=datetime(2026, 3, 1, tzinfo=timezone.utc),
        bucket_granularity="month",
    )

    assert result["apps"]["pi_agent"]["sessions"] == 2
    assert result["total_sessions"] == 2
    assert [bucket["messages"] for bucket in result["sparkline"]["buckets"]] == [1, 1]


def test_a_pre_identity_database_reparses_rows_that_cannot_name_a_session(tmp_path):
    """A row stored before session identity existed reports no session until its
    file is read again. The parse signature did not change, so sync alone would
    never revisit it: the schema step has to drop that file state."""
    db_path = tmp_path / "usage.sqlite3"
    store = UsageEntryStore(db_path)
    store._connect().close()  # runs the schema pass

    with sqlite3.connect(db_path) as conn:
        conn.execute("UPDATE meta SET value = '15' WHERE key = 'schema_version'")
        conn.execute(
            """
            INSERT INTO usage_entries(
                source, file_path, entry_key, model, provider, timestamp,
                input, output, cache_read, cache_write, reasoning, cost,
                message_count, raw_json, billing_json, session_id
            ) VALUES ('codex', '/gone.jsonl', 'k1', 'model-a', 'provider-a', 1,
                      10, 5, 0, 0, 0, 0.0, 1, '{}', '', '')
            """
        )
        conn.execute(
            """
            INSERT INTO file_state(
                source, path, mtime_ns, size, safe_offset, missing, signature,
                updated_at_ms, entry_count
            ) VALUES ('codex', '/gone.jsonl', 1, 2, 0, 0, 'sig', 3, 1)
            """
        )
        conn.commit()

    UsageEntryStore(db_path)._connect().close()

    with sqlite3.connect(db_path) as conn:
        remaining = conn.execute("SELECT source, path FROM file_state").fetchall()
        version = conn.execute(
            "SELECT value FROM meta WHERE key = 'schema_version'"
        ).fetchone()[0]
    assert remaining == [], "a source with anonymous rows must be re-parsed"
    assert version == str(SCHEMA_VERSION)
