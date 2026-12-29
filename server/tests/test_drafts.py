"""Encrypted draft recovery in isolated profiles."""

import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from server.api.patient import router
from server.database.core import connection
from server.database.core.connection import PatientDatabase
from server.utils.current_user import CurrentUser, set_current_user

APP = FastAPI()
APP.include_router(router, prefix="/api/note")
CLIENT = TestClient(APP)
URL = "/api/note/draft/"
SCOPE = {"note_id": None, "candidate": ""}
BODY = {
    **SCOPE,
    "version": None,
    "base_revision": None,
    "raw_transcription": "synthetic-draft-8181",
    "template_data": {"a": "example"},
}


def test_conflict_and_isolation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clinician_ctx: None
) -> None:
    with PatientDatabase(db_dir=tmp_path) as db:
        monkeypatch.setattr(connection, "_db_instance", db)
        result = CLIENT.post(URL + "write", json=BODY)
        assert result.status_code == 200
        receipt = result.json()
        assert receipt["saved_at"]
        assert CLIENT.post(URL + "write", json=BODY).status_code == 409
        assert CLIENT.post(URL + "read", json={**SCOPE, "candidate": "other"}).json() is None
        set_current_user(CurrentUser(17, "other", "admin"))
        assert CLIENT.post(URL + "read", json=SCOPE).json() is None
        set_current_user(CurrentUser(910001, "synthetic", "clinician"))
        assert CLIENT.post(URL + "delete", json={**SCOPE, "version": "stale"}).status_code == 409
        assert (
            CLIENT.post(URL + "delete", json={**SCOPE, "version": receipt["version"]}).status_code
            == 200
        )
        assert CLIENT.post(URL + "read", json=SCOPE).json() is None


@pytest.mark.skipif(Path("/.dockerenv").exists(), reason="desktop only")
def test_forced_exit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clinician_ctx: None) -> None:
    child = """
import os, platformdirs
platformdirs.user_data_dir=lambda *a, **k: os.environ["PROFILE"]
from server.database.core.connection import initialize_database
from server.utils.current_user import CurrentUser, set_current_user
initialize_database()
from server.tests.test_drafts import CLIENT, URL, BODY
set_current_user(CurrentUser(910001,"synthetic","clinician"))
assert CLIENT.post(URL+"write", json=BODY).json()["version"]
os._exit(23)
"""
    env = dict(
        os.environ,
        PROFILE=str(tmp_path),
        TESTING="true",
        DOCKER_CONTAINER="false",
        DB_ENCRYPTION_KEY="synthetic-draft-key",
    )
    result = subprocess.run([sys.executable, "-c", child], env=env, timeout=40, check=False)
    assert result.returncode == 23
    for file in tmp_path.glob("*.sqlite*"):
        assert b"synthetic-draft-8181" not in file.read_bytes()
    for root in (tmp_path, tmp_path / "other"):
        with PatientDatabase("synthetic-draft-key", root) as db:
            monkeypatch.setattr(connection, "_db_instance", db)
            draft = CLIENT.post(URL + "read", json=SCOPE).json()
            if root == tmp_path:
                assert draft["raw_transcription"] == BODY["raw_transcription"]
                assert draft["template_data"] == BODY["template_data"]
            else:
                assert draft is None


def test_stale_note_requires_new_base(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clinician_ctx: None
) -> None:
    with PatientDatabase(db_dir=tmp_path) as db:
        monkeypatch.setattr(connection, "_db_instance", db)
        payload = {"name": "", "encounter_date": "2026-01-01", "raw_transcription": "original"}
        response = CLIENT.post(
            "/api/note/save", json={"patientData": payload, "save_mode": "manual"}
        ).json()
        draft = {**BODY, "note_id": response["id"]}
        assert CLIENT.post(URL + "write", json=draft).status_code == 409
        draft["base_revision"] = response["revision_id"]
        assert CLIENT.post(URL + "write", json=draft).status_code == 200
