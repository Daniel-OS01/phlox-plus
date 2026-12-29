"""Verified pre-upgrade archives. Only publish a completely recovered snapshot."""

import argparse
import hashlib
import json
import os
import sqlite3
import tempfile
from contextlib import closing
from getpass import getpass
from pathlib import Path
from uuid import uuid4

import sqlcipher3
from server.database.core.migrations.runner import SCHEMA_VERSION

_NAMES = {"phlox_database.sqlite", "test_phlox_database.sqlite"}


def _open(path: Path, key: str) -> sqlcipher3.Connection:
    if not key:
        raise ValueError("Backup requires a nonempty encryption key")
    conn = sqlcipher3.connect(str(path))
    conn.execute("PRAGMA key='" + key.replace("'", "''") + "'")
    return conn


def _verify(conn: sqlcipher3.Connection | sqlite3.Connection) -> None:
    if conn.execute("PRAGMA cipher_integrity_check").fetchone():
        raise ValueError("Backup cipher integrity failure")
    if conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise ValueError("Backup integrity failure")
    if conn.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("Backup contains broken references")


def _counts(conn: sqlcipher3.Connection) -> dict[str, int]:
    tables = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {
        name: conn.execute('SELECT count(*) FROM "' + name.replace('"', '""') + '"').fetchone()[0]
        for (name,) in tables
    }


def _documents(path: Path) -> bytes | None:
    if not path.exists():
        return None
    with (
        closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as source,
        closing(sqlite3.connect(":memory:")) as snapshot,
    ):
        source.backup(snapshot)
        _verify_documents(snapshot)
        return snapshot.serialize()


def _verify_documents(docs: sqlite3.Connection) -> None:
    if docs.execute("SELECT 1 FROM sqlite_master WHERE sql LIKE '%USING vec0%'").fetchone():
        # Only vector-enabled profiles require the optional extension.
        import sqlite_vec

        docs.enable_load_extension(True)
        sqlite_vec.load(docs)
        docs.enable_load_extension(False)
    _verify(docs)


def _recover(archive: Path, folder: Path, key: str) -> bytes | None:
    if not archive.is_file():
        raise FileNotFoundError(archive)
    with closing(_open(archive, key)) as source:
        _verify(source)
        name, counts, digest, documents = source.execute(
            "SELECT filename, counts, digest, documents FROM phlox_recovery_v1"
        ).fetchone()
        if name not in _NAMES:
            raise ValueError("Invalid database name")
        with closing(_open(folder / name, key)) as target:
            source.backup(target)
            target.execute("DROP TABLE phlox_recovery_v1")
            target.commit()
        with closing(_open(folder / name, key)) as restored:
            _verify(restored)
            if _counts(restored) != json.loads(counts):
                raise ValueError("Restored table counts differ")
        actual = hashlib.sha256(documents).hexdigest() if documents is not None else None
        if actual != digest:
            raise ValueError("Restored documents differ")
        return documents


def restore_backup(archive: Path, destination: Path, key: str) -> None:
    """Unlock into a new sibling directory. Never overwrite an existing profile."""
    if destination.exists() or destination.is_symlink():
        raise FileExistsError(destination)
    with tempfile.TemporaryDirectory(dir=destination.parent) as work:
        staged = Path(work) / "profile"
        staged.mkdir(mode=0o700)
        documents = _recover(archive, staged, key)
        if documents is not None:
            path = staged / "documents.sqlite"
            path.write_bytes(documents)
            with closing(sqlite3.connect(path)) as docs:
                _verify_documents(docs)
        staged.rename(destination)


def verify_before_upgrade(conn: sqlcipher3.Connection, path: Path, key: str) -> None:
    """Raise before any migration if an existing profile cannot be recovered."""
    if not conn.execute("SELECT 1 FROM sqlite_master WHERE type='table'").fetchone():
        return
    if conn.execute("SELECT 1 FROM sqlite_master WHERE name='schema_version'").fetchone():
        version = conn.execute("SELECT max(version) FROM schema_version").fetchone()[0]
        if (version or 0) >= SCHEMA_VERSION:
            return
    directory = path.parent / "pre-upgrade"
    directory.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=directory) as work:
        archive = Path(work) / "snapshot"
        documents = _documents(path.parent.resolve() / "documents.sqlite")
        digest = hashlib.sha256(documents).hexdigest() if documents is not None else None
        with closing(_open(archive, key)) as target:
            conn.backup(target)
            target.execute("PRAGMA journal_mode=DELETE")
            target.execute(
                "CREATE TABLE phlox_recovery_v1(filename TEXT, counts TEXT, digest TEXT, documents BLOB)"
            )
            target.execute(
                "INSERT INTO phlox_recovery_v1 VALUES(?,?,?,?)",
                (path.name, json.dumps(_counts(conn)), digest, documents),
            )
            target.commit()
        with archive.open("r+b") as handle:
            os.fsync(handle.fileno())
        # Verify exact attachment bytes without writing a plaintext copy at startup.
        if _recover(archive, Path(work), key) != documents:
            raise ValueError("Attachment snapshot mismatch")
        archive.rename(directory / f"{path.name}.{uuid4().hex}.bak")


def main() -> None:
    """Prompt locally for credentials, keeping them out of shell history."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--profile", choices=("desktop", "server"), required=True)
    args = parser.parse_args()
    key = getpass("Original passphrase: ")
    restore_backup(
        args.archive, args.destination, key.encode().hex() if args.profile == "desktop" else key
    )


if __name__ == "__main__":
    main()
