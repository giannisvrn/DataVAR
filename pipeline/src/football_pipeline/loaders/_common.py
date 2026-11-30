"""Shared plumbing for provider loaders: per-match files and the parallel runner."""

from __future__ import annotations

import logging
from collections.abc import Callable, Mapping
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pyarrow as pa

from football_pipeline import raw
from football_pipeline.paths import raw_dir

log = logging.getLogger(__name__)


@dataclass
class LoadResult:
    provider: str
    competitions_written: int = 0
    matches_seen: int = 0
    matches_loaded: int = 0
    matches_skipped: int = 0
    rows: dict[str, int] = field(default_factory=dict)
    failures: dict[str, str] = field(default_factory=dict)

    def record(self, counts: Mapping[str, int]) -> None:
        self.matches_loaded += 1
        for k, v in counts.items():
            self.rows[k] = self.rows.get(k, 0) + v


def match_file(provider: str, table: str, match_id: str) -> Path:
    return raw_dir(provider, table) / f"match_id={match_id}.parquet"


def write_match_tables(
    provider: str, match_id: str, tables: Mapping[str, pa.Table], done_marker: str
) -> dict[str, int]:
    """Write a match's tables, done_marker last: its file means the match is complete."""
    order = [t for t in tables if t != done_marker] + [done_marker]
    for name in order:
        raw.write_table(tables[name], match_file(provider, name, match_id))
    return {name: t.num_rows for name, t in tables.items()}


def remove_match(provider: str, match_id: str) -> None:
    for table in raw.PER_MATCH_TABLES:
        match_file(provider, table, match_id).unlink(missing_ok=True)


def run_matches(
    jobs: Mapping[str, tuple[Callable[..., dict[str, int]], tuple[Any, ...]]],
    workers: int,
    result: LoadResult,
) -> None:
    """Run one job per match (match_id -> (fn, args)), in processes when workers > 1.

    A failed match is logged and recorded in result.failures; the others carry on.
    """
    if not jobs:
        return
    if workers <= 1:
        for mid, (fn, args) in jobs.items():
            try:
                result.record(fn(*args))
            except Exception as exc:
                log.exception("%s match %s failed", result.provider, mid)
                result.failures[mid] = repr(exc)
        return

    with ProcessPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fn, *args): mid for mid, (fn, args) in jobs.items()}
        for done, future in enumerate(as_completed(futures), start=1):
            mid = futures[future]
            try:
                result.record(future.result())
            except Exception as exc:  # noqa: BLE001 - report and carry on
                log.error("%s match %s failed: %r", result.provider, mid, exc)
                result.failures[mid] = repr(exc)
            if done % 25 == 0 or done == len(jobs):
                log.info("  %d/%d matches", done, len(jobs))
