"""Filesystem locations for downloads and the raw Parquet layer."""

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
DBT_DIR = REPO_ROOT / "pipeline" / "dbt"


def data_dir() -> Path:
    """Root data folder. Override with FDP_DATA_DIR (used by tests and CI)."""
    return Path(os.environ.get("FDP_DATA_DIR", REPO_ROOT / "data"))


def downloads_dir(provider: str) -> Path:
    """Untouched provider files, cached so re-parsing never re-downloads."""
    return data_dir() / "downloads" / provider


def raw_dir(provider: str, table: str) -> Path:
    """Raw Parquet layer: data/raw/<provider>/<table>/."""
    return data_dir() / "raw" / provider / table
