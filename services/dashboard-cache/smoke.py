from __future__ import annotations

import json
import os
import sys
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

BASE_URL = (
    sys.argv[1]
    if len(sys.argv) > 1 and sys.argv[1].strip()
    else os.getenv("DASHBOARD_CACHE_SMOKE_URL", "http://127.0.0.1:18080")
).rstrip("/")
KEY = "a" * 64


def request_json(path: str, *, method: str = "GET", body: dict | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(
        f"{BASE_URL}{path}",
        data=data,
        method=method,
        headers={"Content-Type": "application/json"} if data else {},
    )
    with urllib.request.urlopen(request, timeout=5) as response:
        if response.status < 200 or response.status >= 300:
            raise RuntimeError(f"Unexpected HTTP {response.status} for {path}")
        return json.loads(response.read().decode("utf-8"))


def main() -> None:
    health = request_json("/health")
    assert health["status"] == "ok", health

    snapshot = {
        "key": KEY,
        "refreshedAt": 1787353200000,
        "data": {
            "meta": {"generatedAt": "2026-08-21T20:20:00.000Z"},
            "kpis": {"contacts": 123, "meetings": 7},
        },
    }
    stored = request_json(f"/v1/dashboard/{KEY}", method="PUT", body=snapshot)
    assert stored["status"] == "stored", stored

    loaded = request_json(f"/v1/dashboard/{KEY}")
    assert loaded["key"] == KEY, loaded
    assert loaded["data"]["kpis"]["contacts"] == 123, loaded
    assert loaded["data"]["kpis"]["meetings"] == 7, loaded

    stats = request_json("/v1/stats")
    assert stats["entries"] >= 1, stats

    deleted = request_json(f"/v1/dashboard/{KEY}", method="DELETE")
    assert deleted["deleted"] is True, deleted
    print(f"FastAPI dashboard cache smoke test passed at {BASE_URL}")


def check_retention() -> None:
    with TemporaryDirectory() as directory, patch.dict(os.environ, {
        "DASHBOARD_CACHE_DB_PATH": str(Path(directory) / "cache.sqlite3"),
        "DASHBOARD_CACHE_RETENTION_SECONDS": "600",
        "DASHBOARD_CACHE_MAX_ENTRIES": "250",
        "USAGE_DATABASE_URL": "",
    }):
        from fastapi import Response
        from app import SnapshotWrite, db, write_dashboard_snapshot

        now = 1_800_000_000_000
        retained, expired, newest = "a" * 64, "b" * 64, "c" * 64
        with db() as connection:
            connection.executemany(
                "INSERT INTO dashboard_snapshots VALUES (?, ?, ?, '{}')",
                [(retained, now - 599_000, now - 599_000), (expired, now - 601_000, now - 601_000)],
            )

        with patch("app.time.time", return_value=now // 1000):
            write_dashboard_snapshot(newest, SnapshotWrite(key=newest, refreshedAt=now, data={}), Response())

        with db() as connection:
            kept = {row["cache_key"] for row in connection.execute("SELECT cache_key FROM dashboard_snapshots")}
        assert kept == {retained, newest}, kept
    print("FastAPI dashboard cache retention smoke test passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["--retention"]:
        check_retention()
    else:
        main()
