"""Cached downloads from GitHub-hosted open data repositories."""

from __future__ import annotations

import gzip
import json
import time
from pathlib import Path
from typing import Any

import httpx


def client() -> httpx.Client:
    return httpx.Client(timeout=httpx.Timeout(60.0, read=300.0), follow_redirects=True)


def github_url(repository: str, path: str, branch: str = "master") -> str:
    """URL that serves the real file, Git LFS files included.

    raw.githubusercontent.com returns only the LFS pointer for large files;
    github.com/<repo>/raw/... redirects to wherever the content lives.
    """
    return f"https://github.com/{repository}/raw/{branch}/{path}"


def fetch(http: httpx.Client, url: str, dest: Path, *, refresh: bool = False) -> Path:
    """Download url to dest (atomically) unless it is already there."""
    if dest.exists() and not refresh:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    for attempt in range(4):
        try:
            with http.stream("GET", url) as response:
                response.raise_for_status()
                with tmp.open("wb") as fh:
                    for chunk in response.iter_bytes(1 << 20):
                        fh.write(chunk)
            break
        except (httpx.TransportError, httpx.HTTPStatusError) as exc:
            tmp.unlink(missing_ok=True)
            retryable = isinstance(exc, httpx.TransportError) or exc.response.status_code >= 500
            if not retryable or attempt == 3:
                raise
            time.sleep(2**attempt)
    if tmp.stat().st_size < 1024 and tmp.read_bytes().startswith(b"version https://git-lfs"):
        tmp.unlink()
        raise RuntimeError(f"{url} returned a Git LFS pointer, not the file")
    tmp.replace(dest)
    return dest


def read_json(path: Path) -> Any:
    """Read a JSON file, gzipped or not (test fixtures are gzipped)."""
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rb") as fh:
        return json.load(fh)
