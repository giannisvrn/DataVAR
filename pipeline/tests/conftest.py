from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(autouse=True)
def isolated_data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Every test writes to its own data folder, never the repo's data/."""
    data = tmp_path / "data"
    monkeypatch.setenv("FDP_DATA_DIR", str(data))
    return data
