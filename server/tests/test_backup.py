"""Recovery must succeed before an existing profile is upgraded."""

import errno
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import pytest
import sqlcipher3

from server.database.core import backup
from server.database.core.connection import PatientDatabase
from server.database.core.migrations.runner import SCHEMA_VERSION

KEY = "synthetic'key"
MARKER = b"synthetic-attachment-8753"


def previous_profile(root: Path) -> Path:
    with (
        patch("server.database.core.migrations.runner.SCHEMA_VERSION", 10),
        PatientDatabase(KEY, root) as db,
    ):
        db.db.executescript("""
        CREATE TABLE example(id INTEGER PRIMARY KEY);
        CREATE TABLE linked(parent INTEGER REFERENCES example(id));
        INSERT INTO example VALUES(14);
        INSERT INTO linked VALUES(14);

        """)
        path = Path(db.db_path)
    with closing(sqlite3.connect(root / "documents.sqlite")) as docs:
        docs.execute("PRAGMA journal_mode=WAL")
        docs.execute("CREATE TABLE pdf_form_templates(pdf_data BLOB)")
        docs.execute("INSERT INTO pdf_form_templates VALUES (?)", (MARKER,))
        docs.commit()
    return path


def test_recovery(tmp_path: Path) -> None:
    live = previous_profile(tmp_path)
    with PatientDatabase(KEY, tmp_path) as db:
        assert db.db.execute("SELECT version FROM schema_version").fetchone()[0] == SCHEMA_VERSION
    (archive,) = (tmp_path / "pre-upgrade").glob("*.bak")
    assert MARKER not in archive.read_bytes()
    for _ in range(4):
        with PatientDatabase(KEY, tmp_path):
            pass
    assert list(archive.parent.glob("*.bak")) == [archive]
    copy = Path(shutil.copyfile(archive, tmp_path / "portable.bak"))
    before = live.read_bytes()
    restored = tmp_path / "recovered"
    with pytest.raises((sqlcipher3.DatabaseError, ValueError)):
        backup.restore_backup(copy, restored, "incorrect")
    assert not restored.exists()
    backup.restore_backup(copy, restored, KEY)
    with closing(sqlite3.connect(restored / "documents.sqlite")) as docs:
        assert docs.execute("SELECT pdf_data FROM pdf_form_templates").fetchone() == (MARKER,)
    with closing(sqlcipher3.connect(str(restored / live.name))) as recovered:
        recovered.execute("PRAGMA key='synthetic''key'")
        assert recovered.execute("SELECT version FROM schema_version").fetchone() == (10,)
        assert recovered.execute("SELECT id FROM example JOIN linked ON id=parent").fetchall() == [
            (14,)
        ]
    with pytest.raises(FileExistsError):
        backup.restore_backup(copy, tmp_path, KEY)
    copy.write_bytes(copy.read_bytes()[:4096])
    with pytest.raises((sqlcipher3.DatabaseError, ValueError)):
        backup.restore_backup(copy, tmp_path / "broken", KEY)
    assert not (tmp_path / "broken").exists()
    assert before == live.read_bytes()


def test_full_disk_stops_upgrade(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = previous_profile(tmp_path)
    before = path.read_bytes()

    def full(_fd: int) -> None:
        raise OSError(errno.ENOSPC, "full")

    monkeypatch.setattr("os.fsync", full)
    with pytest.raises(OSError, match="full"):
        PatientDatabase(KEY, tmp_path)
    assert before == path.read_bytes()
    assert not list((tmp_path / "pre-upgrade").glob("*.bak"))


def test_failed_verification_stops_upgrade(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = previous_profile(tmp_path)
    before = path.read_bytes()
    with pytest.raises(ValueError, match="decrypt"):
        PatientDatabase("incorrect", tmp_path)
    assert not (tmp_path / "pre-upgrade").exists()
    monkeypatch.setattr(backup, "_recover", lambda *_: b"mismatched")
    with pytest.raises(ValueError, match="snapshot mismatch"):
        PatientDatabase(KEY, tmp_path)
    assert before == path.read_bytes()
    assert not list((tmp_path / "pre-upgrade").iterdir())
