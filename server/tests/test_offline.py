"""Exercise the desktop network guard in a disposable process and profile."""

import os
import socket
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.skipif(Path("/.dockerenv").exists(), reason="desktop only")
def test_offline_desktop(tmp_path: Path) -> None:
    with socket.socket() as trap:
        trap.bind(("127.0.0.1", 0))
        trap.listen()
        proxy = f"http://127.0.0.1:{trap.getsockname()[1]}"
        env = dict(
            os.environ,
            HTTP_PROXY=proxy,
            HTTPS_PROXY=proxy,
            NO_PROXY="",
            PHLOX_OFFLINE="1",
            TESTING="false",
            DOCKER_CONTAINER="false",
            PHLOX_DEMO_MODE="false",
            PROFILE=str(tmp_path),
        )
        subprocess.run([sys.executable, "-c", _SCENARIO], env=env, timeout=60, check=True)
        trap.setblocking(False)
        with pytest.raises(BlockingIOError):
            trap.accept()


_SCENARIO = """
import os
import platformdirs
import httpx
from fastapi.testclient import TestClient

platformdirs.user_data_dir = lambda *args, **kwargs: os.environ["PROFILE"]
from server.server import initialize_and_get_app
from server.database.core.connection import initialize_database
from server.database.repositories.users import ensure_implicit_admin
from server.utils.local_request_token import set_request_token

initialize_database(passphrase="synthetic")
ensure_implicit_admin()
set_request_token("synthetic")
with TestClient(initialize_and_get_app(), headers={"Authorization":"Bearer synthetic"}) as client:
    assert client.get("/api/config/status").json()["offline"]
    trap = os.environ["HTTP_PROXY"]
    for endpoint in ("chat", "transcribe/audio", "config/mcp", "rag/search",
                     "config/local/models/download", "companion/pair", "unknown"):
        response = client.post("/api/" + endpoint, json={"url":trap, "text":"synthetic"})
        assert response.status_code == 403, (endpoint, response.status_code)
    result = client.post("/api/note/save", json={"patientData":{
        "name":"", "encounter_date":"2026-01-01", "raw_transcription":"synthetic",
        "template_data":{}}})
    assert result.status_code == 200, result.status_code
    note = client.get("/api/note/id/" + str(result.json()["id"]))
    assert note.json()["raw_transcription"] == "synthetic"
    assert client.post("/api/note/save", json={}).status_code == 422
    for url in (trap, "http://example.invalid"):
        try:
            httpx.post(url, content="synthetic", follow_redirects=True, timeout=1)
        except httpx.ConnectError as exc:
            assert "disabled in offline" in str(exc), str(exc)
        else:
            raise AssertionError("forwarding allowed")
"""
