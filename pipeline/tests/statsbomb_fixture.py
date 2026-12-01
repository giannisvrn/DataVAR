"""The StatsBomb test match, built on demand instead of shipped in the repo.

StatsBomb's Public Data User Agreement (clause 1.2.1) forbids distributing or
reproducing the data, so the repository holds no StatsBomb files. The first test
run downloads match 3869685 (Argentina v France, 2022 World Cup final) from
StatsBomb's own open-data repository, trims it, and caches the result outside
the repo. Later runs reuse the cache.

The trim keeps events up to index 400 plus the first-half Half End events, the
360 frames for those events, and the full lineups. Links to dropped events are
removed, and the related_events key goes when nothing is left in it.
"""

from __future__ import annotations

import gzip
import json
import os
from pathlib import Path
from typing import Any

import pytest

from football_pipeline import download
from football_pipeline.loaders import statsbomb as sb

MATCH_ID = "3869685"
LAST_INDEX = 400
FILES = ("events", "lineups", "three-sixty")

CACHE_DIR = (
    Path(os.environ.get("FDP_TEST_CACHE", Path.home() / ".cache" / "datavar-tests")) / "statsbomb"
)


def trim(
    events: list[dict[str, Any]], three_sixty: list[dict[str, Any]], lineups: list[dict[str, Any]]
) -> dict[str, list[dict[str, Any]]]:
    kept = [
        e
        for e in events
        if e["index"] <= LAST_INDEX or (e["type"]["name"] == "Half End" and e["period"] == 1)
    ]
    ids = {e["id"] for e in kept}
    out_events = []
    for e in kept:
        e = dict(e)
        if "related_events" in e:
            related = [r for r in e["related_events"] if r in ids]
            if related:
                e["related_events"] = related
            else:
                del e["related_events"]
        out_events.append(e)
    frames = [f for f in three_sixty if f["event_uuid"] in ids]
    return {"events": out_events, "three-sixty": frames, "lineups": lineups}


def _paths(directory: Path) -> dict[str, Path]:
    return {name: directory / f"{MATCH_ID}_{name}.json.gz" for name in FILES}


def build(directory: Path, source: dict[str, Path]) -> dict[str, Path]:
    """Trim the full match files in `source` into gzipped fixtures in `directory`."""
    read = {name: download.read_json(path) for name, path in source.items()}
    trimmed = trim(read["events"], read["three-sixty"], read["lineups"])
    directory.mkdir(parents=True, exist_ok=True)
    paths = _paths(directory)
    for name, path in paths.items():
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(gzip.compress(json.dumps(trimmed[name]).encode()))
        tmp.replace(path)
    return paths


def fixture_paths() -> dict[str, Path]:
    """Paths to the trimmed match, downloading and trimming it on first use.

    Without network access the tests that need it are skipped, unless
    FDP_REQUIRE_FIXTURES=1 (set in CI), where a missing fixture fails the run.
    """
    paths = _paths(CACHE_DIR)
    if all(p.exists() for p in paths.values()):
        return paths
    source_dir = CACHE_DIR / "full"
    try:
        with download.client() as http:
            source = {
                name: download.fetch(
                    http,
                    download.github_url(sb.REPOSITORY, f"data/{name}/{MATCH_ID}.json"),
                    source_dir / f"{name}.json",
                )
                for name in FILES
            }
    except Exception as err:  # network errors come in several types
        if os.environ.get("FDP_REQUIRE_FIXTURES") == "1":
            raise
        pytest.skip(f"StatsBomb test match not cached and not downloadable: {err}")
    return build(CACHE_DIR, source)
