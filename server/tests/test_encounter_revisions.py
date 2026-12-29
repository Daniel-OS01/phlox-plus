"""A generated derivative and a restoration both keep their source and parent."""

from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from server.api.patient import router
from server.database.core import connection
from server.database.core.connection import PatientDatabase


def test_revision_chain(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app = FastAPI()
    app.include_router(router, prefix="/api/note")
    client = TestClient(app)
    patient = {
        "name": "",
        "encounter_date": "2026-01-01",
        "raw_transcription": "source",
        "template_data": {"a": "original"},
    }
    payload = {"patientData": patient, "save_mode": "manual"}
    with PatientDatabase(db_dir=tmp_path) as db:
        monkeypatch.setattr(connection, "_db_instance", db)
        response = client.post("/api/note/save", json=payload).json()
        note = response["id"]
        url = f"/api/note/id/{note}/revisions"
        patient.update(
            id=note,
            revision_id=response["revision_id"],
            revision_origin="generated",
            template_data={"a": "reviewed"},
        )
        assert client.post("/api/note/save", json=payload).status_code == 200
        assert client.post("/api/note/save", json=payload).status_code == 409
    with PatientDatabase(db_dir=tmp_path) as db:
        monkeypatch.setattr(connection, "_db_instance", db)
        second, first = client.get(url).json()
        assert first["raw_transcription"] == second["raw_transcription"] == "source"
        assert second["parent_revision_id"] == first["revision_id"]
        assert second["origin"] == "generated"
        patient.update(
            revision_id=second["revision_id"],
            restored_from=first["revision_id"],
            revision_origin="restored",
            template_data=first["template_data"],
        )
        assert client.post("/api/note/save", json=payload).status_code == 200
    with PatientDatabase(db_dir=tmp_path) as db:
        monkeypatch.setattr(connection, "_db_instance", db)
        restored, prior, original = client.get(url).json()
        assert prior == second and original == first
        assert restored["restored_from"] == first["revision_id"]
        assert restored["parent_revision_id"] == second["revision_id"]
        assert client.get(f"/api/note/id/{note}").json()["template_data"] == {"a": "original"}
