"""Run desktop path resolution in a process with a disposable profile."""

import os
import subprocess
import sys
from pathlib import Path


def test_desktop_test_profile(tmp_path: Path) -> None:
    probe = "from server.constants import DATA_DIR; print(DATA_DIR)"
    for root in (str(tmp_path), "relative", ""):
        result = subprocess.run(
            [sys.executable, "-c", probe],
            cwd=Path(__file__).resolve().parents[2],
            env={**os.environ, "PHLOX_TEST_PROFILE": root, "DOCKER_CONTAINER": "false"},
            capture_output=True,
            text=True,
            check=False,
        )
        if root == str(tmp_path):
            assert result.returncode == 0, result.stderr
            assert Path(result.stdout.strip()) == tmp_path / "data"
        else:
            assert result.returncode != 0
            assert "PHLOX_TEST_PROFILE" in result.stderr
