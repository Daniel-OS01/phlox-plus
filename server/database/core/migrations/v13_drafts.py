"""Drafts live only in the encrypted profile database."""

import sqlcipher3


def migrate(cursor: sqlcipher3.Cursor, _db: sqlcipher3.Connection) -> None:
    """Keep even administrators' drafts private to their account."""
    cursor.execute("""
        CREATE TABLE encounter_drafts(
            owner INTEGER NOT NULL, note_id INTEGER NOT NULL,
            candidate TEXT NOT NULL, version TEXT NOT NULL,
            saved_at TEXT NOT NULL, content TEXT NOT NULL,
            PRIMARY KEY(owner,note_id,candidate))
    """)
    cursor.execute("""
        CREATE TRIGGER delete_drafts AFTER DELETE ON encounters BEGIN
          DELETE FROM encounter_drafts WHERE note_id=OLD.id;
        END
    """)
